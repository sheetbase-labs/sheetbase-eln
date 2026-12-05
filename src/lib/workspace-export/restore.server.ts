import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, mkdirSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { Unzip, UnzipInflate } from 'fflate'
import { z } from 'zod'

import type { ObjectStorage } from '#/lib/file-storage/types'

import type { ArchiveConnection } from './archive.server'
import { ARCHIVE_FORMAT_VERSION } from './format'

const INSERT_BATCH = 500

const FILE_MAX_BYTES = 1024 * 1024 * 1024

// Entries arrive one after another, so only a few writers are ever open; this
// is a safety bound against file-descriptor exhaustion on a hostile archive.
const MAX_CONCURRENT_WRITERS = 16

export interface RestoreReport {
  workspaceId: string
  tables: { name: string; rows: number }[]
  skippedTables: { name: string; reason: string }[]
  files: number
  missingFiles: number
  dryRun: boolean
}

const optionalArchiveString = z
  .union([z.string(), z.literal(false), z.literal(0), z.null()])
  .optional()

const manifestSchema = z.looseObject({
  workspace: z.looseObject({ id: z.string() }),
  tables: z.array(
    z.looseObject({
      name: z.string(),
      rows: z.number(),
      path: optionalArchiveString,
      sha256: optionalArchiveString,
      droppedColumns: z.array(z.unknown()),
    }),
  ),
  files: z.array(
    z.looseObject({
      id: z.unknown().optional(),
      path: optionalArchiveString,
      sha256: optionalArchiveString,
      status: z.unknown().optional(),
    }),
  ),
})

export class RestoreError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RestoreError'
  }
}

export async function extractArchive(
  zipPath: string,
  directory: string,
): Promise<void> {
  const root = resolve(directory)
  const unzip = new Unzip()
  unzip.register(UnzipInflate)
  const active = new Set<Promise<void>>()
  const openStreams = new Set<ReturnType<typeof createWriteStream>>()
  const pendingDrains: Promise<unknown>[] = []
  const failures: Error[] = []

  unzip.onfile = (file) => {
    if (file.name.endsWith('/')) return
    const target = resolve(root, file.name)

    if (!target.startsWith(root + sep)) {
      failures.push(new RestoreError(`unsafe path in archive: ${file.name}`))

      return
    }

    // Everything below runs synchronously inside `unzip.push`, so the entry's
    // data callback is wired before fflate has a chance to buffer any of it.
    mkdirSync(dirname(target), { recursive: true })
    const out = createWriteStream(target, { flags: 'wx', mode: 0o600 })
    openStreams.add(out)

    const done = new Promise<void>((resolveFile) => {
      out.on('error', (error) => {
        failures.push(error)
        resolveFile()
      })

      out.on('close', () => {
        openStreams.delete(out)
        resolveFile()
      })
    }).finally(() => active.delete(done))

    active.add(done)

    file.ondata = (error, chunk, final) => {
      if (error) {
        failures.push(error)
        out.destroy()

        return
      }

      if (out.destroyed) return

      if (!out.write(chunk)) {
        // `drain` never fires once the stream is ending or destroyed, so a
        // close also releases the wait.
        pendingDrains.push(
          Promise.race([once(out, 'drain').catch(() => undefined), done]),
        )
      }

      if (final) out.end()
    }

    file.start()
  }

  try {
    for await (const chunk of createReadStream(zipPath)) {
      // SAFETY: A file read stream without an encoding yields Buffer chunks.
      unzip.push(chunk as Uint8Array)

      if (failures.length > 0) throw failures[0]

      if (pendingDrains.length > 0) {
        await Promise.all(pendingDrains.splice(0))
      }

      if (active.size >= MAX_CONCURRENT_WRITERS) await Promise.race(active)

      if (failures.length > 0) throw failures[0]
    }

    unzip.push(new Uint8Array(0), true)
    await Promise.all(active)

    if (failures.length > 0) throw failures[0]
  } catch (error) {
    for (const out of openStreams) out.destroy()
    throw error
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256')

  for await (const chunk of createReadStream(path)) {
    // SAFETY: A file read stream without an encoding yields Buffer chunks.
    hash.update(chunk as Uint8Array)
  }

  return hash.digest('hex')
}

const identifier = (name: string) => `"${name.replace(/"/g, '""')}"`

async function insertTable(
  conn: ArchiveConnection,
  name: string,
  path: string,
): Promise<number> {
  const [schema, table] = name.split('.')
  const target = `${identifier(schema)}.${identifier(table)}`

  const { rows: columnRows } = await conn.query<{ name: string }>(
    `SELECT a.attname::text AS name
       FROM pg_attribute a
      WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attgenerated = ''`,
    [target],
  )

  const columns = new Set(columnRows.map((r) => r.name))
  const readable = Readable.from(createReadStream(path, 'utf8'))
  let carry = ''
  let batch: string[] = []
  let total = 0

  const flush = async () => {
    if (batch.length === 0) return

    const present = new Set<string>()

    for (const line of batch) {
      const record = z.record(z.string(), z.json()).safeParse(JSON.parse(line))

      if (!record.success) continue

      for (const key of Object.keys(record.data)) {
        if (columns.has(key)) present.add(key)
      }
    }

    const list = [...present].map(identifier).join(', ')

    await conn.query(
      `INSERT INTO ${target} (${list})
       SELECT ${list} FROM jsonb_populate_recordset(NULL::${target}, $1::jsonb)
       ${name === 'internal.user' ? 'ON CONFLICT (id) DO NOTHING' : ''}`,
      [`[${batch.join(',')}]`],
    )
    total += batch.length
    batch = []
  }

  for await (const piece of readable) {
    // SAFETY: The underlying file stream was opened with UTF-8 encoding.
    carry += piece as string
    const lines = carry.split('\n')
    carry = lines.pop() ?? ''

    for (const line of lines) {
      if (!line) continue
      batch.push(line)

      if (batch.length >= INSERT_BATCH) await flush()
    }
  }

  if (carry) batch.push(carry)
  await flush()

  return total
}

export async function restoreWorkspaceArchive(input: {
  zipPath: string
  connect: () => Promise<ArchiveConnection>
  storage: ObjectStorage
  dryRun?: boolean
}): Promise<RestoreReport> {
  const dryRun = input.dryRun ?? false
  const directory = await mkdtemp(join(tmpdir(), 'sheetbase-restore-'))

  try {
    await extractArchive(input.zipPath, directory)

    const parsed: unknown = JSON.parse(
      await readFile(join(directory, 'manifest.json'), 'utf8'),
    )

    const identity = z
      .looseObject({ kind: z.unknown(), formatVersion: z.unknown() })
      .safeParse(parsed)

    if (
      !identity.success ||
      identity.data.kind !== 'sheetbase-workspace-export' ||
      identity.data.formatVersion !== ARCHIVE_FORMAT_VERSION
    ) {
      throw new RestoreError('This is not a Sheetbase workspace archive.')
    }

    const manifest = manifestSchema.parse(parsed)

    await manifest.tables.reduce(
      (previous, table) =>
        previous.then(async () => {
          if (!table.path || !table.sha256) return

          if ((await sha256Of(join(directory, table.path))) !== table.sha256) {
            throw new RestoreError(
              `${table.name} does not match its recorded hash.`,
            )
          }
        }),
      Promise.resolve(),
    )

    const restorableFiles = manifest.files.flatMap((file) =>
      file.status === 'ok' && file.path ? [{ ...file, path: file.path }] : [],
    )

    await restorableFiles.reduce(
      (previous, file) =>
        previous.then(async () => {
          if ((await sha256Of(join(directory, file.path))) !== file.sha256) {
            throw new RestoreError(
              `File ${String(file.id)} does not match its recorded hash.`,
            )
          }
        }),
      Promise.resolve(),
    )

    const skippedTables: RestoreReport['skippedTables'] = []

    const plan = manifest.tables.flatMap((table) => {
      if (!table.path || table.rows === 0) return []

      if (table.droppedColumns.length > 0 && table.name !== 'internal.user') {
        skippedTables.push({
          name: table.name,
          reason:
            'holds secrets, which are not in an archive: create them again',
        })

        return []
      }

      return [{ ...table, path: table.path }]
    })

    const report: RestoreReport = {
      workspaceId: manifest.workspace.id,
      tables: plan.map((t) => ({ name: t.name, rows: t.rows })),
      skippedTables,
      files: restorableFiles.length,
      missingFiles: manifest.files.length - restorableFiles.length,
      dryRun,
    }

    if (dryRun) return report

    const conn = await input.connect()

    try {
      const { rows: superRows } = await conn.query(
        'SELECT rolsuper FROM pg_roles WHERE rolname = current_user',
      )

      if (superRows[0]?.rolsuper !== true) {
        throw new RestoreError(
          'Restoring needs a database login that can switch triggers off (a superuser).',
        )
      }

      const { rows: existing } = await conn.query(
        'SELECT 1 FROM api.workspaces WHERE id = $1::uuid',
        [manifest.workspace.id],
      )

      if (existing.length > 0) {
        throw new RestoreError(
          'This workspace already exists here. Restore into an empty database.',
        )
      }

      await restorableFiles.reduce(
        (previous, file) =>
          previous.then(async () => {
            const storageKey = file.path.replace(/^files\//, '')

            if (await input.storage.head(storageKey)) return
            const bytes = createReadStream(join(directory, file.path))
            // SAFETY: The unencoded file stream yields Buffer/Uint8Array chunks.
            await input.storage.putStream(
              storageKey,
              Readable.toWeb(bytes) as ReadableStream<Uint8Array>,
              FILE_MAX_BYTES,
            )
          }),
        Promise.resolve(),
      )

      await conn.query('BEGIN')

      try {
        await conn.query('SET LOCAL session_replication_role = replica')

        for (const table of plan) {
          await insertTable(conn, table.name, join(directory, table.path))
        }

        await conn.query('COMMIT')
      } catch (error) {
        await conn.query('ROLLBACK').catch(() => undefined)
        throw error
      }
    } finally {
      await conn.end().catch(() => undefined)
    }

    return report
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
