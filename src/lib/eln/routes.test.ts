// @vitest-environment node
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { readZip } from './zip-read'
import { buildElnArchive } from './eln-archive'
import {
  handleElnImport,
  handleProjectElnExport,
  handleRecordElnExport,
} from './routes'
import type { ElnRoutesIo } from './routes'
import type {
  SessionAuthDeps,
  postgrestRpc as PostgrestRpc,
  recordDataExportReceipt as RecordDataExportReceipt,
} from '../request-auth'

vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://unused:unused@127.0.0.1:1/unused')
  vi.stubEnv('FORMULA_DATABASE_URL', 'postgresql://unused:unused@127.0.0.1:1/x')
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-at-least-thirty-two-characters')
  vi.stubEnv('PGRST_JWT_SECRET', 'test-jwt-secret-at-least-thirty-two-chars')
})

const select =
  vi.fn<
    (
      resource: string,
      query: string,
    ) => Promise<{ status: number; body: readonly unknown[] }>
  >()

const rpc =
  vi.fn<
    (
      name: string,
      args: Parameters<typeof PostgrestRpc>[1],
      token: string,
    ) => Promise<{ status: number; body: unknown }>
  >()

const receipt =
  vi.fn<
    (input: Parameters<typeof RecordDataExportReceipt>[0]) => Promise<void>
  >()

const io: ElnRoutesIo = {
  postgrestSelect: (resource, query, token) => {
    void token

    return select(resource, query)
  },
  postgrestRpc: (name, args, token) => rpc(name, args, token),
  recordDataExportReceipt: (input) => receipt(input),
}

const auth: SessionAuthDeps = {
  getSession: async (headers) =>
    headers.get('x-test-user')
      ? { user: { id: headers.get('x-test-user')! }, session: { id: 's' } }
      : null,
  getWorkspaceForUser: async () => ({ id: 'ws' }),
  mintToken: async () => 'tok',
}

const REC = '11111111-1111-4111-8111-111111111111'
const PROJ = '22222222-2222-4222-8222-222222222222'
const FILE = '33333333-3333-4333-8333-333333333333'

const asUser = { 'x-test-user': 'u1' }

const get = (path: string, headers: Record<string, string> = asUser) =>
  new Request(`http://t/api/${path}`, { headers })

const record = {
  id: REC,
  workspace_id: 'ws',
  project_id: PROJ,
  identifier: 'EXP-001',
  title: 'Run 1',
  kind: 'experiment',
  status: 'draft',
  tags: ['a'],
  properties: {},
  custom_fields: {},
  created_at: '2026-10-01T00:00:00Z',
}

const textBlock = {
  id: 'b1',
  type: 'rich_text',
  order: 1,
  payload_schema_version: 1,
  payload: {
    doc: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }],
    },
  },
}

const fileBlock = {
  id: 'b2',
  type: 'file',
  order: 2,
  payload_schema_version: 1,
  payload: { fileRecordId: FILE },
}

const storage = {
  getStream: async () => ({
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('abc'))
        controller.close()
      },
    }),
    byteSize: 3,
  }),
}

beforeEach(() => {
  select.mockReset()
  rpc.mockReset()
  receipt.mockReset()
  receipt.mockResolvedValue(undefined)
  select.mockImplementation(async (resource: string, query: string) => {
    switch (resource) {
      case 'records':
        if (query.includes('project_id='))
          return {
            status: 200,
            body: [
              record,
              {
                ...record,
                id: '44444444-4444-4444-8444-444444444444',
                identifier: 'EXP-002',
              },
            ],
          }

        return {
          status: 200,
          body: [record, { id: FILE, identifier: 'FIL-001' }],
        }
      case 'blocks':
        return { status: 200, body: [textBlock, fileBlock] }
      case 'file_objects':
        return {
          status: 200,
          body: [
            {
              record_id: FILE,
              storage_key: 'k',
              display_name: 'a.txt',
              media_type: 'text/plain',
              byte_size: 3,
              status: 'active',
            },
          ],
        }
      case 'signatures':
        return {
          status: 200,
          body: [
            {
              id: 'sig',
              revision_id: 'rev',
              signer_user_id: 'u1',
              signer_name: 'Ada',
              signer_role: 'scientist',
              signature_meaning: 'authored',
              auth_method: 'password',
              revision_integrity_digest: 'f'.repeat(64),
              signed_at: '2026-10-02T00:00:00Z',
            },
          ],
        }
      case 'projects':
        return {
          status: 200,
          body: [
            {
              id: PROJ,
              workspace_id: 'ws',
              key: 'P1',
              title: 'Proj',
              status: 'active',
            },
          ],
        }
    }

    return { status: 200, body: [] }
  })
  rpc.mockImplementation(async (name: string) =>
    name === 'audit_events'
      ? {
          status: 200,
          body: {
            formatVersion: 1,
            events: [],
            hasMore: false,
            nextCursor: null,
          },
        }
      : { status: 200, body: {} },
  )
})

describe('handleRecordElnExport', () => {
  it('returns an .eln with file bytes, signatures and audit, and a receipt', async () => {
    const res = await handleRecordElnExport(
      get(`export/record/${REC}/eln`),
      REC,
      auth,
      storage,
      io,
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/vnd.eln+zip')
    expect(res.headers.get('content-disposition')).toContain('.eln"')
    const entries = readZip(new Uint8Array(await res.arrayBuffer()))
    const names = [...entries.keys()]
    expect(names).toContain('EXP-001 Run 1/EXP-001 Run 1/files/a.txt')
    expect(names.some((n) => n.endsWith('/signatures.json'))).toBe(true)
    expect(names.some((n) => n.endsWith('/audit.csv'))).toBe(true)
    expect(receipt).toHaveBeenCalledOnce()
    expect(receipt.mock.calls[0][0]).toMatchObject({
      objectType: 'record',
      objectId: REC,
      format: 'eln',
      actorUserId: 'u1',
    })
  })

  it('404s on a record the caller cannot see, with no receipt', async () => {
    select.mockResolvedValue({ status: 200, body: [] })

    const res = await handleRecordElnExport(
      get(`export/record/${REC}/eln`),
      REC,
      auth,
      storage,
      io,
    )

    expect(res.status).toBe(404)
    expect(receipt).not.toHaveBeenCalled()
  })

  it('rejects unauthenticated and malformed requests', async () => {
    expect(
      (await handleRecordElnExport(get('x', {}), REC, auth, storage, io))
        .status,
    ).toBe(401)
    expect(
      (await handleRecordElnExport(get('x'), 'not-a-uuid', auth, storage, io))
        .status,
    ).toBe(404)
  })

  it('fails with 502 when audit history is unavailable', async () => {
    rpc.mockResolvedValue({ status: 500, body: {} })

    const res = await handleRecordElnExport(get('x'), REC, auth, storage, io)

    expect(res.status).toBe(502)
    expect(receipt).not.toHaveBeenCalled()
  })

  it('lists unreadable stored files as missing instead of failing', async () => {
    const unreadable = {
      getStream: async () => {
        throw new Error('gone')
      },
    }

    const res = await handleRecordElnExport(get('x'), REC, auth, unreadable, io)

    expect(res.status).toBe(200)
    const names = [...readZip(new Uint8Array(await res.arrayBuffer())).keys()]
    expect(names.some((n) => n.includes('/files/'))).toBe(false)
  })
})

describe('handleProjectElnExport', () => {
  it('bundles every experiment and writes one receipt each', async () => {
    const res = await handleProjectElnExport(
      get(`export/project/${PROJ}/eln`),
      PROJ,
      auth,
      storage,
      io,
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('P1 Proj.eln')
    expect(receipt).toHaveBeenCalledTimes(2)
  })

  it('404s for an unknown project', async () => {
    select.mockResolvedValue({ status: 200, body: [] })
    const res = await handleProjectElnExport(get('x'), PROJ, auth, storage, io)
    expect(res.status).toBe(404)
  })
})

describe('handleElnImport', () => {
  async function archive() {
    const { bytes } = await buildElnArchive({
      name: 'x',
      workspaceId: 'ws',
      exportedAt: '2026-10-21T00:00:00Z',
      experiments: [
        {
          record: {
            id: REC,
            identifier: 'EXP-009',
            title: 'Imported',
            kind: 'experiment',
            status: 'draft',
            tags: ['t'],
          },
          blocks: [
            {
              id: 'b',
              type: 'rich_text',
              order: 1,
              payloadSchemaVersion: 1,
              payload: textBlock.payload,
            },
          ],
          files: [],
          datasets: [],
          signatures: [],
          auditCsv: '',
        },
      ],
    })

    return bytes
  }

  const post = (body: Uint8Array | null, project = PROJ) =>
    new Request(`http://t/api/import/eln?projectId=${project}`, {
      method: 'POST',
      headers: asUser,
      body: body === null ? null : new Uint8Array(body),
    })

  it('creates draft experiments with a provenance block', async () => {
    select.mockResolvedValue({ status: 200, body: [{ id: PROJ }] })
    rpc.mockResolvedValue({
      status: 200,
      body: { record: { id: 'new', identifier: 'EXP-050', title: 'Imported' } },
    })
    const res = await handleElnImport(post(await archive()), auth, io)
    expect(res.status).toBe(201)
    const json = await res.json()
    expect(json.created).toEqual([
      { id: 'new', identifier: 'EXP-050', title: 'Imported', files: 0 },
    ])
    const args = rpc.mock.calls[0][1]
    expect(args).toMatchObject({
      p_project_id: PROJ,
      p_kind: 'experiment',
      p_status: 'draft',
      p_tags: ['t'],
    })
    const blocks = z.array(z.unknown()).parse(args.p_blocks)
    expect(blocks).toHaveLength(2)
    expect(JSON.stringify(blocks[1])).toContain('EXP-009')
  })

  it('stores attached files and points file blocks at the new records', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    const stored: Array<{ key: string; bytes: number }> = []

    const memory = {
      putStream: async (key: string, body: ReadableStream<Uint8Array>) => {
        const bytes = new Uint8Array(await new Response(body).arrayBuffer())
        stored.push({ key, bytes: bytes.length })

        return {
          byteSize: BigInt(bytes.length),
          checksum: createHash('sha256').update(bytes).digest('hex'),
        }
      },
      getStream: storage.getStream,
      head: async () => null,
      delete: async () => undefined,
    }

    const { bytes } = await buildElnArchive({
      name: 'x',
      workspaceId: 'ws',
      exportedAt: '2026-10-21T00:00:00Z',
      experiments: [
        {
          record: {
            id: REC,
            identifier: 'EXP-009',
            title: 'With a gel',
            kind: 'experiment',
            status: 'draft',
            tags: [],
          },
          blocks: [
            {
              id: 'b',
              type: 'rich_text',
              order: 1,
              payloadSchemaVersion: 1,
              payload: textBlock.payload,
            },
            {
              id: 'f',
              type: 'file',
              order: 2,
              payloadSchemaVersion: 1,
              payload: { fileRecordId: FILE, fileIdentifier: 'FIL-0001' },
            },
          ],
          files: [
            {
              fileRecordId: FILE,
              fileIdentifier: 'FIL-0001',
              displayName: 'gel.png',
              mediaType: 'image/png',
              bytes: png,
            },
          ],
          datasets: [],
          signatures: [],
          auditCsv: '',
        },
      ],
    })

    select.mockResolvedValue({ status: 200, body: [{ id: PROJ }] })
    rpc.mockImplementation(async (name) => {
      if (name === 'create_file_upload')
        return {
          status: 200,
          body: [{ record_id: 'new-file', identifier: 'FIL-0900' }],
        }

      if (name === 'finalize_file_upload') return { status: 200, body: {} }

      return {
        status: 200,
        body: { record: { id: 'new', identifier: 'EXP-050', title: 'x' } },
      }
    })

    const res = await handleElnImport(post(bytes), auth, io, memory)
    expect(res.status).toBe(201)
    expect((await res.json()).created[0].files).toBe(1)
    expect(stored.map((s) => s.bytes)).toEqual([png.length])

    const upload = rpc.mock.calls.find((c) => c[0] === 'create_file_upload')
    expect(upload?.[1]).toMatchObject({
      p_project_id: PROJ,
      p_display_name: 'gel.png',
      p_media_type: 'image/png',
      p_byte_size: png.length,
    })

    const create = rpc.mock.calls.find(
      (c) => c[0] === 'create_record_with_blocks',
    )

    const blocks = z
      .array(z.looseObject({ type: z.string(), payload: z.unknown() }))
      .parse(create?.[1].p_blocks)

    expect(blocks.map((b) => b.type)).toEqual([
      'rich_text',
      'file',
      'rich_text',
    ])
    expect(blocks[1].payload).toMatchObject({
      fileRecordId: 'new-file',
      fileIdentifier: 'FIL-0900',
      displayName: 'gel.png',
      mediaType: 'image/png',
      byteSize: png.length,
    })
  })

  it('rejects non-.eln bodies and unknown projects', async () => {
    expect(
      (await handleElnImport(post(new Uint8Array([1, 2, 3])), auth, io)).status,
    ).toBe(400)
    select.mockResolvedValue({ status: 200, body: [] })
    expect(
      (await handleElnImport(post(await archive()), auth, io)).status,
    ).toBe(404)
    expect((await handleElnImport(post(null), auth, io)).status).toBe(400)
  })

  it('reports a partial failure with what was created', async () => {
    select.mockResolvedValue({ status: 200, body: [{ id: PROJ }] })
    rpc.mockResolvedValue({ status: 422, body: { error: 'nope' } })
    const res = await handleElnImport(post(await archive()), auth, io)
    expect(res.status).toBe(422)
    expect((await res.json()).error.code).toBe('import_failed')
  })
})
