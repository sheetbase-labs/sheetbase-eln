import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { once } from 'node:events'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'

import { getPool } from '#/db/pool.server'
import { env } from '#/env.server'
import { verifyWorkspaces } from '#/lib/audit-verification'
import { LocalFileStorage } from '#/lib/file-storage'
import {
  defaultBackupDeps,
  findBackup,
  resolveWorkspaceDestination,
  runBackup,
} from '#/lib/workspace-export/backup.server'
import { restoreWorkspaceArchive } from '#/lib/workspace-export/restore.server'

import { applyMigrations } from './lib/migrations.mjs'

function flag(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)

  return index === -1 ? undefined : process.argv[index + 1]
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url)
  parsed.pathname = `/${database}`

  return parsed.toString()
}

const steps: { step: string; ms: number; detail?: string }[] = []

async function timed<T>(
  step: string,
  run: () => Promise<T>,
  detail?: (value: T) => string,
): Promise<T> {
  const started = Date.now()
  const value = await run()
  steps.push({ step, ms: Date.now() - started, detail: detail?.(value) })
  console.log(`✓ ${step} (${((Date.now() - started) / 1000).toFixed(1)}s)`)

  return value
}

function fail(message: string): never {
  throw new Error(message)
}

async function main(): Promise<void> {
  const adminUrl = process.env.MIGRATION_DATABASE_URL

  if (!adminUrl) fail('MIGRATION_DATABASE_URL is required.')

  const pool = getPool(env.DATABASE_URL)
  const startedAt = Date.now()

  const workspaceId =
    flag('workspace') ??
    (
      await pool.query<{ id: string }>(
        'SELECT id::text FROM api.workspaces ORDER BY created_at LIMIT 1',
      )
    ).rows[0]?.id

  if (!workspaceId) fail('There is no workspace to recover.')

  const destination = await resolveWorkspaceDestination(pool, workspaceId)

  if (!destination.separate) {
    fail(
      'Backups are kept in the same database as the data, so they are not off-site. Set an off-site copy in Settings → Backups and export first.',
    )
  }

  if (process.argv.includes('--run-backup')) {
    const outcome = await timed('Take a fresh backup', () =>
      runBackup(defaultBackupDeps(), { workspaceId, trigger: 'manual' }),
    )

    if (!outcome.ok) fail('The fresh backup failed; see Settings → Backups.')
  }

  const latest = await pool.query<{ id: string }>(
    `SELECT id::text FROM internal.workspace_backups
      WHERE workspace_id = $1::uuid AND status = 'succeeded'
      ORDER BY started_at DESC LIMIT 1`,
    [workspaceId],
  )

  const backupId = latest.rows[0]?.id

  if (!backupId) fail('There is no good backup to recover from yet.')

  const backup = await findBackup(pool, workspaceId, backupId)

  if (!backup?.storageKey || !backup.sha256)
    fail('The backup row is incomplete.')

  const workdir = await mkdtemp(join(tmpdir(), 'sheetbase-drill-'))
  const archivePath = join(workdir, 'backup.zip')
  const scratch = `sheetbase_drill_${randomBytes(4).toString('hex')}`

  const admin = new Client({
    connectionString: process.env.DRILL_ADMIN_DATABASE_URL ?? env.DATABASE_URL,
  })

  const scratchState = { created: false }

  try {
    await timed(
      'Download from the bucket and check its SHA-256',
      async () => {
        const opened = await destination.storage.getStream(backup.storageKey!)
        const hash = createHash('sha256')

        const file = createWriteStream(archivePath)
        const reader = opened.stream.getReader()

        for (;;) {
          const { done, value } = await reader.read()

          if (done) break
          hash.update(value)

          if (!file.write(value)) await once(file, 'drain')
        }

        file.end()
        await once(file, 'finish')

        const actual = hash.digest('hex')

        if (actual !== backup.sha256)
          fail(
            `The downloaded copy does not match: ${actual} != ${backup.sha256}.`,
          )

        if ((await stat(archivePath)).size !== backup.byteSize)
          fail('The downloaded copy is not the size that was recorded.')

        return opened.byteSize
      },
      (bytes) => `${bytes} bytes`,
    )

    await admin.connect()

    await timed('Create an empty database and migrate it', async () => {
      await admin.query(`CREATE DATABASE ${scratch} OWNER migrator`)
      scratchState.created = true

      const migrator = new Client({
        connectionString: withDatabase(adminUrl, scratch),
      })

      await migrator.connect()

      try {
        await migrator.query(
          `SELECT set_config('sheetbase.sheet_instance_write', 'rpc-v1', false)`,
        )
        await applyMigrations(migrator, './drizzle')
      } finally {
        await migrator.end()
      }
    })

    const scratchUrl = withDatabase(env.DATABASE_URL, scratch)

    const report = await timed(
      'Restore the archive (rows and files)',
      () =>
        restoreWorkspaceArchive({
          zipPath: archivePath,
          connect: async () => {
            const client = new Client({ connectionString: scratchUrl })
            await client.connect()

            return {
              query: async (text, values = []) => client.query(text, values),
              end: () => client.end(),
            }
          },
          storage: new LocalFileStorage(join(workdir, 'files')),
          dryRun: false,
        }),
      (done) =>
        `${done.tables.reduce((n, t) => n + t.rows, 0)} rows, ${done.files} files`,
    )

    const restoredRows = report.tables.reduce((n, t) => n + t.rows, 0)

    const notRestored = (backup.rowCount ?? restoredRows) - restoredRows

    if (
      notRestored < 0 ||
      (notRestored > 0 && report.skippedTables.length === 0)
    )
      fail(
        `Restored ${restoredRows} rows but the backup recorded ${backup.rowCount}, and no table was skipped to explain it.`,
      )

    const recount = new Client({ connectionString: scratchUrl })
    await recount.connect()

    try {
      for (const table of report.tables) {
        const [schema, name] = table.name.split('.')

        const { rows } = await recount.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM ${JSON.stringify(schema)}.${JSON.stringify(name)}`,
        )

        if (Number(rows[0]?.n) !== table.rows)
          fail(
            `${table.name} holds ${rows[0]?.n} rows after the restore; the archive had ${table.rows}.`,
          )
      }
    } finally {
      await recount.end()
    }

    const audit = await timed(
      'Verify the audit trail and signed revisions',
      async () => {
        const client = new Client({ connectionString: scratchUrl })
        await client.connect()

        try {
          return await verifyWorkspaces(client, 0)
        } finally {
          await client.end()
        }
      },
      (rows) => rows.map((row) => `${row.slug}=${row.result.ok}`).join(' '),
    )

    const badAudit = audit.filter((row) => !row.result.ok)

    if (badAudit.length > 0)
      fail(
        `Audit verification failed for ${badAudit.map((r) => r.slug).join(', ')}.`,
      )

    const result = {
      ok: true,
      workspaceId,
      backupId,
      backupStartedAt: backup.startedAt,

      recoveryPointSeconds: Math.round(
        (startedAt - new Date(backup.startedAt).getTime()) / 1000,
      ),

      recoveryTimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      archiveBytes: backup.byteSize,
      rows: restoredRows,
      rowsNotRestored: notRestored,
      skippedTables: report.skippedTables,
      files: report.files,
      missingFilesAtBackup: report.missingFiles,
      auditWorkspacesVerified: audit.length,
      steps,
    }

    console.log(JSON.stringify(result, null, 2))

    const reportPath = flag('report')

    if (reportPath) await writeFile(reportPath, JSON.stringify(result, null, 2))
  } finally {
    await rm(workdir, { recursive: true, force: true })

    if (scratchState.created && !process.argv.includes('--keep')) {
      await admin
        .query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`)
        .catch(() => undefined)
    }

    await admin.end().catch(() => undefined)
    await pool.end().catch(() => undefined)
  }
}

try {
  await main()
  process.exit(0)
} catch (error) {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
