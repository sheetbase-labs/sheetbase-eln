// @vitest-environment node
import { createHash } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { ObjectStorage } from '#/lib/file-storage'
import {
  handleImportCommit,
  readAndParse,
  handleImportFileRead,
  handleImportReview,
} from './server'
import type { ImportFileWire, ImportHandlerDeps } from './server'
import { sniffImportFormat, zipStore } from '#/lib/import-parse'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/unused'
  process.env.FORMULA_DATABASE_URL = 'postgresql://localhost:5432/unused'
  process.env.BETTER_AUTH_SECRET = 'test-secret-test-secret-test-secret'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-test-jwt-secret-000'
})

const WORKSPACE = '11111111-1111-4111-8111-111111111111'
const FILE_ID = '22222222-2222-4222-8222-222222222222'
const DATASET_ID = '33333333-3333-4333-8333-333333333333'
const PARSER_ID = '44444444-4444-4444-8444-444444444444'
const PARSER_VERSION_ID = '55555555-5555-4555-8555-555555555555'
const CSV = 'sample\nS1\nS2\nS3\n'

type Json = z.core.util.JSONType

interface RpcAnswer {
  status: number
  body: Json
}

interface Transport {
  parserVersions: Json[]
  rpc: (name: string, args: Record<string, Json>) => Promise<RpcAnswer>
}

const transport: Transport = {
  parserVersions: [],
  rpc: async () => ({ status: 400, body: {} }),
}

const rpcCalls: Array<{ name: string; args: Record<string, Json> }> = []
const parserFailures: Json[][] = []

const deps: ImportHandlerDeps = {
  getSession: async () => ({
    user: { id: 'user-1' },
    session: { id: 'session-1' },
  }),
  getWorkspaceForUser: async () => ({ id: WORKSPACE }),
  mintToken: async () => 'scoped-token',
  recordParserFailure: async (_context, fileId, versionId, code, message) => {
    parserFailures.push([fileId, versionId, code, message])
  },
}

function json(body: Json, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function fixtureFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    'http://localhost',
  )

  const sent = z.string().safeParse(init?.body ?? null)

  if (url.pathname.startsWith('/rpc/')) {
    const name = url.pathname.slice('/rpc/'.length)

    const args = sent.success
      ? z.record(z.string(), z.json()).parse(JSON.parse(sent.data))
      : {}

    rpcCalls.push({ name, args })

    if (name === 'ensure_parser')
      return json({ parserId: PARSER_ID, parserVersionId: PARSER_VERSION_ID })

    const answer = await transport.rpc(name, args)

    return json(answer.body, answer.status)
  }

  const resource = url.pathname.slice(1)

  if (resource === 'parser_versions') return json(transport.parserVersions)

  if (resource === 'dataset_import_files') return json([state.file])

  if (resource === 'datasets')
    return json([
      {
        id: DATASET_ID,
        workspace_id: WORKSPACE,
        schema_version_id: 'sv-1',
        revision: 1,
        lifecycle: 'active',
      },
    ])

  return json([
    {
      field_id: 'f1',
      label: 'Sample',
      logical_type: 'text',
      nullable: true,
      quantity: null,
    },
  ])
}

vi.stubGlobal('fetch', fixtureFetch)

interface FixtureState {
  file: Json
}

const state: FixtureState = { file: {} }

function previewAnswer(): RpcAnswer {
  return {
    status: 200,
    body: {
      summary: {
        total: 3,
        added: 3,
        planned: 0,
        new: 3,
        flagged: 0,
        skipped: 0,
      },
      rows: [
        { index: 1, outcome: 'new', plannedKey: null, flags: [] },
        { index: 2, outcome: 'new', plannedKey: null, flags: [] },
        { index: 3, outcome: 'new', plannedKey: null, flags: [] },
      ],
    },
  }
}

function fixture(
  csv: string | Uint8Array = CSV,
  parserVersions: Json[] = [],
  filename = 'cov.csv',
) {
  const bytes = csv instanceof Uint8Array ? csv : new TextEncoder().encode(csv)
  const checksum = createHash('sha256').update(bytes).digest('hex')

  const storage: ObjectStorage = {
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

  state.file = {
    id: FILE_ID,
    workspace_id: WORKSPACE,
    dataset_id: DATASET_ID,
    filename,
    media_type: 'text/csv',
    byte_size: bytes.byteLength,
    checksum,
    storage_key: `${WORKSPACE}/x/y`,
    format: sniffImportFormat(filename),
    status: 'parsed',
    parse_error: null,
  }

  transport.parserVersions = parserVersions
  transport.rpc = async (name) =>
    name === 'preview_dataset_import_rows'
      ? previewAnswer()
      : { status: 400, body: {} }

  return storage
}

interface CommitOverrides {
  fileId?: string
  datasetId?: string
  idempotencyKey?: string
  sheetName?: string
}

const fileReadBodySchema = z.object({
  parser: z.unknown().nullable(),
  recognitionMessage: z.string(),
})

function request(overrides: CommitOverrides = {}) {
  return new Request('http://app.invalid/api/import/commit', {
    method: 'POST',
    body: JSON.stringify({
      fileId: FILE_ID,
      datasetId: DATASET_ID,
      mapping: { sources: [{ source: 'sample', fieldId: 'f1', unit: null }] },
      idempotencyKey: 'key-1',
      ...overrides,
    }),
  })
}

beforeEach(() => {
  rpcCalls.length = 0
  parserFailures.length = 0
  transport.parserVersions = []
  transport.rpc = async () => ({ status: 400, body: {} })
})

it('selects measurements after a workbook cover through resume, review and commit, without changing raw identity', async () => {
  const workbook = zipStore({
    'xl/workbook.xml':
      '<workbook><sheets><sheet name="Cover" r:id="rId1"/><sheet name="Measurements" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':
      '<worksheet><row><c t="inlineStr"><is><t>Instrument run cover</t></is></c></row></worksheet>',
    'xl/worksheets/sheet2.xml':
      '<worksheet><row><c t="inlineStr"><is><t>sample</t></is></c></row><row><c t="inlineStr"><is><t>MEASURED-17</t></is></c></row></worksheet>',
  })

  const storage = fixture(new Uint8Array(workbook), [], 'instrument.xlsx')

  const read = await handleImportFileRead(
    new Request(
      `http://app.invalid/api/import/files?fileId=${FILE_ID}&sheetName=Measurements`,
    ),
    deps,
    storage,
  )

  expect(await read.json()).toMatchObject({
    fileId: FILE_ID,
    checksum: createHash('sha256')
      .update(new Uint8Array(workbook))
      .digest('hex'),
    sheet: {
      name: 'Measurements',
      sheetNames: ['Cover', 'Measurements'],
      sampleRows: [{ sample: 'MEASURED-17' }],
    },
  })
  const missing = await handleImportReview(request(), deps, storage)
  expect(missing.status).toBe(422)
  expect(await missing.json()).toMatchObject({
    error: { code: 'worksheet_required' },
  })

  const invalid = await handleImportCommit(
    request({ sheetName: 'Missing' }),
    deps,
    storage,
  )

  expect(invalid.status).toBe(422)

  const review = await handleImportReview(
    request({ sheetName: 'Measurements' }),
    deps,
    storage,
  )

  expect(await review.json()).toMatchObject({
    ok: true,
    rows: expect.arrayContaining([
      expect.objectContaining({ values: { sample: 'MEASURED-17' } }),
    ]),
  })
  await handleImportCommit(
    request({ sheetName: 'Measurements' }),
    deps,
    storage,
  )

  const args = rpcCalls.find(
    (call) => call.name === 'commit_dataset_import',
  )?.args

  expect(args).toMatchObject({
    p_file_id: FILE_ID,
    p_mapping: { sheetName: 'Measurements' },
    p_rows: [expect.objectContaining({ values: { f1: 'MEASURED-17' } })],
  })
})

it('reports the cause the commit RPC raised, not a canned regulated sentence', async () => {
  const storage = fixture()
  transport.rpc = async (name) =>
    name === 'preview_dataset_import_rows'
      ? previewAnswer()
      : {
          status: 400,
          body: {
            code: '22023',
            message: 'import key belongs to another request',
          },
        }
  const response = await handleImportCommit(request(), deps, storage)
  expect(await response.json()).toEqual({
    ok: false,
    committed: 0,
    errors: [
      {
        code: 'commit_failed',
        message: 'import key belongs to another request',
      },
    ],
  })
  expect(parserFailures).toHaveLength(0)
})

it('records the parser receipt the SB107 message names, not always approval', async () => {
  const storage = fixture()
  transport.rpc = async (name) =>
    name === 'preview_dataset_import_rows'
      ? previewAnswer()
      : {
          status: 400,
          body: {
            code: 'SB107',
            message: 'regulated Dataset requires an approved parser version',
          },
        }
  const response = await handleImportCommit(request(), deps, storage)
  expect(await response.json()).toEqual({
    ok: false,
    committed: 0,
    errors: [
      {
        code: 'commit_failed',
        message: 'regulated Dataset requires an approved parser version',
      },
    ],
  })
  expect(parserFailures).toEqual([
    [FILE_ID, PARSER_VERSION_ID, 'parser_not_approved', expect.any(String)],
  ])
})

it('describes structured row rejections instead of echoing the bare code', async () => {
  const storage = fixture()
  transport.rpc = async (name) =>
    name === 'preview_dataset_import_rows'
      ? previewAnswer()
      : {
          status: 200,
          body: {
            ok: false,
            errors: [{ code: 'required_value', rowIndex: 1 }],
          },
        }
  const response = await handleImportCommit(request(), deps, storage)
  expect(await response.json()).toEqual({
    ok: false,
    committed: 0,
    errors: [
      {
        row: 1,
        code: 'required_value',
        message: 'A required field is missing.',
      },
    ],
  })
})

it('names the draft parser instead of repeating the found headers', async () => {
  const csv = 'sample,ntu,dil,timestamp\nS1,1,2,2026-01-01T00:00:00Z\n'

  const storage = fixture(csv, [
    {
      id: PARSER_VERSION_ID,
      parser_id: PARSER_ID,
      version: 4,
      status: 'draft',
      signature: { requiredHeaders: ['sample', 'ntu', 'dil', 'timestamp'] },
      parsers: {
        id: PARSER_ID,
        key: 'sheetbase.tb02-turbidity',
        name: 'TB-02 CSV',
        format: 'csv',
      },
    },
  ])

  transport.rpc = async () => ({
    status: 200,
    body: { parserId: PARSER_ID, parserVersionId: PARSER_VERSION_ID },
  })

  const response = await handleImportFileRead(
    new Request(`http://app.invalid/api/import/files?fileId=${FILE_ID}`),
    deps,
    storage,
  )

  const body = await response
    .json()
    .then((decoded) => fileReadBodySchema.parse(decoded))

  expect(body.parser).toBeNull()
  expect(body.recognitionMessage).toContain('match no approved parser')
  expect(body.recognitionMessage).toContain('TB-02 CSV v4 is a draft')
  expect(body.recognitionMessage).not.toContain('Expected a header set')
})

const storedFileSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  dataset_id: z.string().nullable(),
  filename: z.string(),
  media_type: z.string().nullable(),
  byte_size: z.number(),
  checksum: z.string(),
  storage_key: z.string(),
  format: z.string(),
  status: z.string(),
  parse_error: z.string().nullable(),
})

function storedFile(): ImportFileWire {
  const file = storedFileSchema.parse(state.file)

  return { ...file, byte_size: String(file.byte_size) }
}

it('reads 3,000 rows and refuses a file with one more, before anything is saved', async () => {
  const rows = (count: number) =>
    `sample\n${Array.from({ length: count }, (_, i) => `S${i}`).join('\n')}\n`

  const ok = fixture(rows(3_000))

  expect((await readAndParse(ok, storedFile())).sheet.rows).toHaveLength(3_000)

  const over = fixture(rows(3_001))

  await expect(readAndParse(over, storedFile())).rejects.toThrow(
    /exceeds 3,000 rows\. Filter to the rows you need first/,
  )
  expect(rpcCalls).toEqual([])
})
