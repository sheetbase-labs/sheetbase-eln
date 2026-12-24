// @vitest-environment node
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type { ObjectStorage } from '#/lib/file-storage'

import { importMoveFile } from './file-items.server'
import type { MoveFileJob } from './file-items.server'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/unused'
  process.env.FORMULA_DATABASE_URL = 'postgresql://localhost:5432/unused'
  process.env.BETTER_AUTH_SECRET = 'test-secret-test-secret-test-secret'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-test-jwt-secret-000'
})

type Json = z.core.util.JSONType

const WORKSPACE = '11111111-1111-4111-8111-111111111111'
const FILE_ID = '22222222-2222-4222-8222-222222222222'
const DATASET_ID = '33333333-3333-4333-8333-333333333333'
const PROJECT_ID = '44444444-4444-4444-8444-444444444444'

const calls: Array<{ path: string; body: Json }> = []
let fields: Json[] = []
let file: Json = {}

function json(body: Json, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    'http://localhost',
  )

  const sent = z.string().safeParse(init?.body ?? null)
  const body: Json = sent.success ? z.json().parse(JSON.parse(sent.data)) : null

  calls.push({ path: url.pathname, body })

  const name = url.pathname.replace(/^\/rpc\//, '')

  if (name === 'create_dataset_structure_from_file') {
    fields = z.object({ p_fields: z.array(z.json()) }).parse(body).p_fields

    return json({ schema_definition_id: 'sd-1', schema_version_id: 'sv-1' })
  }

  if (name === 'ensure_parser')
    return json({ parserId: 'parser-1', parserVersionId: 'pv-1' })

  if (name === 'preview_dataset_import_rows')
    return json({ summary: { total: 2, added: 2 }, rows: [] })

  if (name === 'commit_dataset_import')
    return json({ ok: true, importId: 'imp-1', datasetRevision: 2 })

  if (url.pathname === '/dataset_import_files') return json([file])

  if (url.pathname === '/datasets' && init?.method === 'POST')
    return json([{ id: DATASET_ID, revision: 1 }], 201)

  if (url.pathname === '/datasets')
    return json([
      {
        id: DATASET_ID,
        workspace_id: WORKSPACE,
        schema_version_id: 'sv-1',
        revision: 1,
        lifecycle: 'active',
      },
    ])

  if (url.pathname === '/dataset_schema_version_fields') return json(fields)

  return json([])
})

function storageWith(text: string, filename: string): ObjectStorage {
  const bytes = new TextEncoder().encode(text)

  file = {
    id: FILE_ID,
    workspace_id: WORKSPACE,
    dataset_id: null,
    filename,
    media_type: 'text/csv',
    byte_size: bytes.byteLength,
    checksum: createHash('sha256').update(bytes).digest('hex'),
    storage_key: `${WORKSPACE}/x/y`,
    format: 'csv',
    status: 'parsed',
    parse_error: null,
  }

  return {
    putStream: vi.fn(),
    getStream: vi.fn(async () => ({
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes)
          controller.close()
        },
      }),
      byteSize: bytes.byteLength,
    })),
    head: vi.fn(),
    delete: vi.fn(),
  }
}

const job: MoveFileJob = {
  id: 'item-1',
  kind: 'datafiles',
  name: 'Plate reads.csv',
  fileRecordId: null,
  importFileId: FILE_ID,
  sha256: null,
  projectId: PROJECT_ID,
  source: 'Old ELN',
}

const context = {
  userId: 'user-1',
  workspaceId: WORKSPACE,
  sessionId: 'lab-move',
  token: 'scoped-token',
}

beforeEach(() => {
  calls.length = 0
  fields = []
})

describe('a moved-in data file', () => {
  it('becomes a dataset in the project, with old IDs swapped for the moved records', async () => {
    const storage = storageWith(
      'Sample,OD600\nLG-00012,0.41\nLG-00013,0.38\n',
      'Plate reads.csv',
    )

    const oldIds = vi.fn(async () => ({ 'LG-00012': 'SMP-0001' }))

    const result = await importMoveFile(job, {
      context,
      request: new Request('http://localhost'),
      storage,
      oldIds,
    })

    expect(result).toEqual({ datasetId: DATASET_ID, revision: 2 })
    expect(oldIds).toHaveBeenCalledWith(['LG-00012', 'LG-00013'])

    const made = calls.find((c) => c.path === '/datasets' && c.body !== null)

    expect(made?.body).toMatchObject({
      name: 'Plate reads',
      primary_project_id: PROJECT_ID,
      description: 'Moved in from Old ELN (Plate reads.csv).',
    })

    const commit = calls.find((c) => c.path === '/rpc/commit_dataset_import')

    const rows = z
      .object({
        p_rows: z.array(z.object({ values: z.record(z.string(), z.json()) })),
      })
      .parse(commit?.body).p_rows

    expect(rows.map((r) => Object.values(r.values))).toEqual([
      expect.arrayContaining(['SMP-0001']),
      expect.arrayContaining(['LG-00013']),
    ])
  })

  it('refuses a file past 3,000 rows and makes nothing', async () => {
    const lines = Array.from({ length: 3001 }, (_, i) => `S${i},1`)

    const storage = storageWith(
      `Sample,Value\n${lines.join('\n')}\n`,
      'big.csv',
    )

    const result = await importMoveFile(job, {
      context,
      request: new Request('http://localhost'),
      storage,
      oldIds: async () => ({}),
    })

    expect(result).toEqual({
      error: expect.stringMatching(/3,001 rows; a data file brings in 3,000/),
    })
    expect(calls.some((c) => c.path === '/datasets')).toBe(false)
  })

  it('needs a project to go in', async () => {
    expect(
      await importMoveFile(
        { ...job, projectId: null },
        {
          context,
          request: new Request('http://localhost'),
          storage: storageWith('a\n1\n', 'a.csv'),
          oldIds: async () => ({}),
        },
      ),
    ).toEqual({ error: 'Choose a project for this file to go in.' })
  })
})
