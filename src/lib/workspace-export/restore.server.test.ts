// @vitest-environment node
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { z } from 'zod'

import type { ObjectStorage } from '#/lib/file-storage/types'

import {
  RestoreError,
  extractArchive,
  restoreWorkspaceArchive,
} from './restore.server'

const unusedStorage: ObjectStorage = {
  async putStream() {
    throw new Error('dry run must not write files')
  },
  async getStream() {
    throw new Error('dry run must not read storage')
  },
  async head() {
    throw new Error('dry run must not inspect storage')
  },
  async delete() {
    throw new Error('dry run must not delete files')
  },
}

async function dryRun(manifest: z.core.util.JSONType) {
  const directory = await mkdtemp(join(tmpdir(), 'sheetbase-manifest-test-'))

  try {
    const zipPath = join(directory, 'archive.zip')
    await writeFile(
      zipPath,
      zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)) }),
    )

    return await restoreWorkspaceArchive({
      zipPath,
      dryRun: true,
      storage: unusedStorage,
      connect: async () => {
        throw new Error('dry run must not connect')
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

describe('workspace archive manifest', () => {
  it('accepts missing and falsy paths and hashes with extra metadata', async () => {
    const report = await dryRun({
      kind: 'sheetbase-workspace-export',
      formatVersion: 1,
      workspace: { id: 'workspace', custom: 'retained' },
      generator: { version: 'custom' },
      tables: [
        { name: 'api.a', rows: 0, droppedColumns: [] },
        { name: 'api.b', rows: 0, path: false, sha256: 0, droppedColumns: [] },
        {
          name: 'api.c',
          rows: 0,
          path: 'unused',
          sha256: '',
          droppedColumns: [],
        },
      ],
      files: [
        { status: 'missing' },
        { id: 'empty', status: 'ok', path: '', sha256: false },
        { id: 'zero', status: 'ok', path: 0, sha256: null },
      ],
    })

    expect(report).toMatchObject({
      workspaceId: 'workspace',
      tables: [],
      files: 0,
      missingFiles: 3,
      dryRun: true,
    })
  })

  it('checks archive identity before validating required structure', async () => {
    await expect(dryRun({ kind: 'other', formatVersion: 1 })).rejects.toThrow(
      'This is not a Sheetbase workspace archive.',
    )
    await expect(
      dryRun({ kind: 'sheetbase-workspace-export', formatVersion: 2 }),
    ).rejects.toThrow('This is not a Sheetbase workspace archive.')
    await expect(
      dryRun({ kind: 'sheetbase-workspace-export', formatVersion: 1 }),
    ).rejects.toThrow()
    await expect(
      dryRun({
        kind: 'sheetbase-workspace-export',
        formatVersion: 1,
        workspace: { id: 'workspace' },
        tables: 'not-an-array',
        files: [],
      }),
    ).rejects.toThrow()
  })
})

async function withArchive(
  entries: Record<string, Uint8Array>,
  run: (paths: {
    zipPath: string
    out: string
    parent: string
  }) => Promise<void>,
) {
  const parent = await mkdtemp(join(tmpdir(), 'sheetbase-extract-test-'))

  try {
    const zipPath = join(parent, 'archive.zip')
    const out = join(parent, 'out')
    await writeFile(zipPath, zipSync(entries))
    await run({ zipPath, out, parent })
  } finally {
    await rm(parent, { recursive: true, force: true })
  }
}

describe('extractArchive', () => {
  it('extracts nested entries byte for byte with private permissions', async () => {
    const binary = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251)

    await withArchive(
      {
        'a/b/c.txt': strToU8('nested'),
        'files/001.bin': binary,
        'top.txt': strToU8('top'),
      },
      async ({ zipPath, out }) => {
        await extractArchive(zipPath, out)

        expect(await readFile(join(out, 'a/b/c.txt'), 'utf8')).toBe('nested')
        expect(await readFile(join(out, 'top.txt'), 'utf8')).toBe('top')
        expect(
          Buffer.compare(
            await readFile(join(out, 'files/001.bin')),
            Buffer.from(binary),
          ),
        ).toBe(0)
        expect((await stat(join(out, 'a/b/c.txt'))).mode & 0o777).toBe(0o600)
      },
    )
  })

  it('rejects a path that escapes the directory and writes nothing outside it', async () => {
    await withArchive(
      { 'ok.txt': strToU8('ok'), '../escape.txt': strToU8('bad') },
      async ({ zipPath, out, parent }) => {
        await expect(extractArchive(zipPath, out)).rejects.toBeInstanceOf(
          RestoreError,
        )

        expect(await readdir(parent)).not.toContain('escape.txt')
      },
    )
  })

  it('extracts many nested files', async () => {
    const entries: Record<string, Uint8Array> = {}

    for (let index = 0; index < 50; index += 1) {
      entries[`dir${index % 5}/sub/${index}.bin`] = new Uint8Array(20_000).fill(
        index,
      )
    }

    await withArchive(entries, async ({ zipPath, out }) => {
      await extractArchive(zipPath, out)

      for (let index = 0; index < 50; index += 1) {
        const bytes = await readFile(
          join(out, `dir${index % 5}/sub/${index}.bin`),
        )

        expect(bytes.byteLength).toBe(20_000)
        expect(bytes[0]).toBe(index)
      }
    })
  })
})
