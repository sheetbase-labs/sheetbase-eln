// @vitest-environment node

import { z } from 'zod'
import { afterAll, describe, expect, it, vi } from 'vitest'

import type { ProviderProfile } from './ai-providers/types'
import { sweepEmbeddings } from './embedding-index.server'
import type { EmbedFn, EmbeddingConnection } from './embedding-index.server'

vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/test')
  vi.stubEnv(
    'FORMULA_DATABASE_URL',
    'postgresql://test:test@localhost:5432/test',
  )
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-at-least-thirty-two-characters')
  vi.stubEnv('PGRST_JWT_SECRET', 'test-jwt-secret-at-least-thirty-two-chars')
})

afterAll(() => vi.unstubAllEnvs())

const WS_A = '00000000-0000-4000-8000-00000000000a'
const WS_B = '00000000-0000-4000-8000-00000000000b'

const profile: ProviderProfile = {
  id: 'local-embed',
  label: 'Local',
  kind: 'local',
  baseUrl: 'http://localhost:1',
  model: 'chat',
  embeddingModel: 'embed',
  pricing: {
    inputMicrousdPerMillionTokens: 0,
    outputMicrousdPerMillionTokens: 0,
  },
}

interface Doc {
  workspace_id: string
  object_id: string
  body: string
}

function database(docs: Doc[]) {
  const done = new Set<string>()
  const inserts: unknown[][] = []
  const selects: string[][] = []

  const conn: EmbeddingConnection = {
    // SAFETY: the fake answers only the sweep's own statements, shaped as the rows each query expects.
    query: (async (text: string, values: unknown[] = []) => {
      if (text.includes('FROM api.workspace_settings')) {
        return {
          rows: [WS_A, WS_B].map((workspace_id) => ({
            workspace_id,
            embeddings_profile: profile.id,
            ai_cloud_egress_enabled: true,
          })),
        }
      }

      if (text.includes('FROM api.search_documents')) {
        const workspaces = z.array(z.string()).parse(values[0])
        selects.push(workspaces)
        const limit = Number(values[2])

        return {
          rows: docs
            .filter(
              (doc) =>
                workspaces.includes(doc.workspace_id) &&
                !done.has(doc.object_id),
            )
            .slice(0, limit)
            .map((doc) => ({
              object_type: 'record',
              object_id: doc.object_id,
              workspace_id: doc.workspace_id,
              title: 'T',
              identifier: 'ID',
              kind: 'record',
              body: doc.body,
              old_hash: null,
              old_model: null,
            })),
        }
      }

      if (text.includes('INSERT INTO api.search_embeddings')) {
        inserts.push(values)
        done.add(String(values[2]))
      }

      return { rows: [] }
    }) as EmbeddingConnection['query'],
    end: async () => {},
  }

  return { conn, inserts, selects }
}

const embedder: EmbedFn = async (_profile, _key, texts) => ({
  vectors: texts.map(() => [0.5, 0.25]),
  tokens: texts.length,
  model: 'embed',
})

const longBody = Array.from(
  { length: 6 },
  (_, index) => `Paragraph ${index}. ${'word '.repeat(220)}`,
).join('\n\n')

describe('sweepEmbeddings', () => {
  it('writes every chunk of a document in one unnest insert', async () => {
    const { conn, inserts } = database([
      { workspace_id: WS_A, object_id: 'doc-1', body: longBody },
    ])

    await sweepEmbeddings(conn, [profile], {
      embed: embedder,
      backoff: new Map(),
    })

    expect(inserts).toHaveLength(1)

    const chunkNos = z.array(z.number()).parse(inserts[0][5])
    const texts = z.array(z.string()).parse(inserts[0][6])
    const vectors = z.array(z.string()).parse(inserts[0][7])

    expect(chunkNos.length).toBeGreaterThan(1)
    expect(chunkNos).toEqual(chunkNos.map((_, index) => index))
    expect(texts).toHaveLength(chunkNos.length)
    expect(vectors).toEqual(chunkNos.map(() => '[0.5,0.25]'))
  })

  it('backs off a failing workspace and keeps embedding healthy ones', async () => {
    const { conn, selects } = database([
      { workspace_id: WS_A, object_id: 'a-1', body: 'alpha' },
      { workspace_id: WS_A, object_id: 'a-2', body: 'alpha two' },
      { workspace_id: WS_B, object_id: 'b-1', body: 'beta' },
      { workspace_id: WS_B, object_id: 'b-2', body: 'beta two' },
    ])

    const embeddedFor: string[] = []

    const embed: EmbedFn = async (p, key, texts) => {
      if (texts.some((text) => text.includes('alpha'))) {
        throw new Error('provider down')
      }

      embeddedFor.push(...texts)

      return embedder(p, key, texts)
    }

    const total = await sweepEmbeddings(conn, [profile], {
      embed,
      limit: 2,
      backoff: new Map(),
      now: () => 1_000,
    })

    expect(selects[0]).toEqual(expect.arrayContaining([WS_A, WS_B]))
    expect(selects[1]).toEqual([WS_B])
    expect(total.embedded).toBe(2)
    expect(total.failed).toBe(1)
    expect(embeddedFor).toHaveLength(2)
  })

  it('retries a backed-off workspace once the backoff expires', async () => {
    const backoff = new Map([[WS_A, 10_000]])

    const first = database([
      { workspace_id: WS_A, object_id: 'a-1', body: 'x' },
    ])

    await sweepEmbeddings(first.conn, [profile], {
      embed: embedder,
      backoff,
      now: () => 5_000,
    })

    expect(first.inserts).toHaveLength(0)

    const second = database([
      { workspace_id: WS_A, object_id: 'a-1', body: 'x' },
    ])

    await sweepEmbeddings(second.conn, [profile], {
      embed: embedder,
      backoff,
      now: () => 10_001,
    })

    expect(second.inserts).toHaveLength(1)
    expect(backoff.has(WS_A)).toBe(false)
  })
})
