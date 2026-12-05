import { createHash } from 'node:crypto'

import type { QueryResultRow } from 'pg'

import { PooledClient } from '#/db/pool.server'
import { env } from '#/env.server'

import { SEMANTIC_OBJECT_TYPES, chunkDocument } from './ai-embeddings'
import { getProviderConfiguration } from './ai-providers/config.server'
import { EMBEDDING_BATCH, embedTexts } from './ai-providers/embeddings'
import { isCloudProvider } from './ai-providers/types'
import type { ProviderDeps, ProviderProfile } from './ai-providers/types'
import { logger } from './logger'

export const EMBEDDING_SWEEP_DOCUMENTS = 25
const SWEEP_INTERVAL_MS = 60_000
const MAX_BATCHES_PER_SWEEP = 20
const DEFAULT_BACKOFF_MS = 5 * 60_000

// Workspaces whose provider just failed, keyed to the time they may be tried
// again. In-memory per process: enough to stop one broken provider starving
// every healthy workspace behind it.
const workspaceBackoffUntil = new Map<string, number>()

export interface EmbeddingBackoffOptions {
  backoff?: Map<string, number>
  backoffMs?: number
  now?: () => number
}

export interface EmbeddingConnection {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: T[] }>
  end: () => Promise<void>
}

interface WorkspaceRow extends QueryResultRow {
  workspace_id: string
  embeddings_profile: string
  ai_cloud_egress_enabled: boolean
}

interface PendingRow extends QueryResultRow {
  object_type: string
  object_id: string
  workspace_id: string
  title: string
  identifier: string
  kind: string
  body: string
  old_hash: string | null
  old_model: string | null
}

export interface EmbeddingSweepResult {
  workspaces: number
  scanned: number
  embedded: number
  unchanged: number
  failed: number
  chunks: number
  tokens: number
}

export type EmbedFn = typeof embedTexts

export function documentHash(doc: {
  title: string
  identifier: string
  kind: string
  body: string
}): string {
  return createHash('md5')
    .update(`${doc.title}\n${doc.identifier}\n${doc.kind}\n${doc.body}`)
    .digest('hex')
}

export function embeddingModelId(profile: ProviderProfile): string {
  return `${profile.id}:${profile.embeddingModel ?? profile.model}`
}

function vectorLiteral(vector: readonly number[]): string {
  return `[${vector.map((v) => Math.round(v * 1e7) / 1e7).join(',')}]`
}

interface UsableProfile {
  profile: ProviderProfile
  apiKey: string | undefined
}

export async function usableWorkspaces(
  conn: EmbeddingConnection,
  profiles: readonly ProviderProfile[],
): Promise<Map<string, UsableProfile>> {
  const { rows } = await conn.query<WorkspaceRow>(
    `SELECT workspace_id, embeddings_profile, ai_cloud_egress_enabled
       FROM api.workspace_settings
      WHERE semantic_search_enabled AND ai_enabled
        AND embeddings_profile IS NOT NULL`,
  )

  const out = new Map<string, UsableProfile>()
  const profilesById = new Map<string, ProviderProfile>()

  for (const profile of profiles)
    if (!profilesById.has(profile.id)) profilesById.set(profile.id, profile)

  for (const row of rows) {
    const profile = profilesById.get(row.embeddings_profile)

    if (!profile?.embeddingModel || profile.kind === 'anthropic') continue

    if (isCloudProvider(profile.kind) && !row.ai_cloud_egress_enabled) continue

    const apiKey = profile.apiKeyEnv
      ? process.env[profile.apiKeyEnv]
      : undefined

    if (profile.apiKeyEnv && !apiKey) continue
    out.set(row.workspace_id, { profile, apiKey })
  }

  return out
}

export async function sweepEmbeddingsBatch(
  conn: EmbeddingConnection,
  profiles: readonly ProviderProfile[],
  options: {
    limit?: number
    embed?: EmbedFn
    deps?: ProviderDeps
  } & EmbeddingBackoffOptions = {},
): Promise<EmbeddingSweepResult> {
  const embed = options.embed ?? embedTexts
  const backoff = options.backoff ?? workspaceBackoffUntil
  const backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS
  const now = (options.now ?? Date.now)()

  const result: EmbeddingSweepResult = {
    workspaces: 0,
    scanned: 0,
    embedded: 0,
    unchanged: 0,
    failed: 0,
    chunks: 0,
    tokens: 0,
  }

  const usable = await usableWorkspaces(conn, profiles)

  for (const [workspaceId, until] of backoff) {
    if (until <= now) backoff.delete(workspaceId)
    else usable.delete(workspaceId)
  }

  result.workspaces = usable.size

  if (usable.size === 0) return result

  const { rows } = await conn.query<PendingRow>(
    `SELECT d.object_type, d.object_id, d.workspace_id, d.title, d.identifier,
            d.kind, d.body, e.text_hash AS old_hash, e.model_id AS old_model
       FROM api.search_documents d
       LEFT JOIN api.search_embeddings e
              ON e.object_type = d.object_type AND e.object_id = d.object_id
             AND e.chunk_no = 0
      WHERE d.workspace_id = ANY ($1::uuid[])
        AND d.object_type = ANY ($2::text[])
        AND (d.title <> '' OR d.identifier <> '' OR d.body <> '')
        AND (e.object_id IS NULL OR d.updated_at > e.updated_at)
      ORDER BY d.updated_at DESC NULLS LAST
      LIMIT $3`,
    [
      [...usable.keys()],
      [...SEMANTIC_OBJECT_TYPES],
      options.limit ?? EMBEDDING_SWEEP_DOCUMENTS,
    ],
  )

  result.scanned = rows.length

  const broken = new Set<string>()

  for (const row of rows) {
    const use = usable.get(row.workspace_id)

    if (!use || broken.has(row.workspace_id)) continue
    const modelId = embeddingModelId(use.profile)
    const hash = documentHash(row)

    try {
      if (row.old_hash === hash && row.old_model === modelId) {
        await conn.query(
          `UPDATE api.search_embeddings SET updated_at = now()
            WHERE object_type = $1 AND object_id = $2`,
          [row.object_type, row.object_id],
        )
        result.unchanged += 1
        continue
      }

      const chunks = chunkDocument(row)

      const batchStarts = Array.from(
        { length: Math.ceil(chunks.length / EMBEDDING_BATCH) },
        (_, index) => index * EMBEDDING_BATCH,
      )

      const embedded = await Promise.all(
        batchStarts.map((start) => {
          const part = chunks.slice(start, start + EMBEDDING_BATCH)

          return embed(
            use.profile,
            use.apiKey,
            part.map((chunk) => chunk.text),
            options.deps,
          )
        }),
      )

      const vectors: number[][] = []

      for (const done of embedded) {
        vectors.push(...done.vectors)
        result.tokens += done.tokens
      }

      await conn.query('BEGIN')

      try {
        await conn.query(
          `DELETE FROM api.search_embeddings
            WHERE object_type = $1 AND object_id = $2`,
          [row.object_type, row.object_id],
        )

        if (chunks.length > 0) {
          await conn.query(
            `INSERT INTO api.search_embeddings
               (workspace_id, object_type, object_id, chunk_no, chunk_text,
                text_hash, model_id, embedding)
             SELECT $1::uuid, $2::text, $3::uuid, u.chunk_no, u.chunk_text,
                    $4::text, $5::text, u.embedding::extensions.vector
               FROM unnest($6::int[], $7::text[], $8::text[])
                 AS u(chunk_no, chunk_text, embedding)`,
            [
              row.workspace_id,
              row.object_type,
              row.object_id,
              hash,
              modelId,
              chunks.map((chunk) => chunk.chunkNo),
              chunks.map((chunk) => chunk.text),
              chunks.map((_, index) => vectorLiteral(vectors[index])),
            ],
          )
        }

        await conn.query('COMMIT')
      } catch (error) {
        await conn.query('ROLLBACK')
        throw error
      }

      result.embedded += 1
      result.chunks += chunks.length
    } catch (error) {
      result.failed += 1
      broken.add(row.workspace_id)
      backoff.set(row.workspace_id, now + backoffMs)
      logger.warn('embedding sweep could not read an object', {
        workspace_id: row.workspace_id,
        object_type: row.object_type,
        object_id: row.object_id,
        profile: use.profile.id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return result
}

export async function sweepEmbeddings(
  conn: EmbeddingConnection,
  profiles: readonly ProviderProfile[],
  options: {
    limit?: number
    maxBatches?: number
    embed?: EmbedFn
    deps?: ProviderDeps
  } & EmbeddingBackoffOptions = {},
): Promise<EmbeddingSweepResult> {
  const total: EmbeddingSweepResult = {
    workspaces: 0,
    scanned: 0,
    embedded: 0,
    unchanged: 0,
    failed: 0,
    chunks: 0,
    tokens: 0,
  }

  const limit = options.limit ?? EMBEDDING_SWEEP_DOCUMENTS

  for (let batch = 0; batch < (options.maxBatches ?? MAX_BATCHES_PER_SWEEP);) {
    batch += 1
    const done = await sweepEmbeddingsBatch(conn, profiles, options)
    total.workspaces = Math.max(total.workspaces, done.workspaces)

    for (const key of [
      'scanned',
      'embedded',
      'unchanged',
      'failed',
      'chunks',
      'tokens',
    ] as const) {
      total[key] += done[key]
    }

    // Failed workspaces are backed off, so each batch either drops one or
    // makes progress; stop once nothing usable remains or a batch is short.
    if (done.workspaces === 0) break

    if (done.scanned < limit && done.failed === 0) break

    if (done.embedded === 0 && done.unchanged === 0 && done.failed === 0) break
  }

  return total
}

export async function connectForEmbeddings(): Promise<EmbeddingConnection> {
  const client = new PooledClient({ connectionString: env.DATABASE_URL })
  await client.connect()

  return {
    query: async (text, values = []) => client.query(text, values),
    end: () => client.end(),
  }
}

const STARTED = Symbol.for('sheetbaseEmbeddingIndexerStarted')

interface EmbeddingIndexerFlags {
  [STARTED]?: boolean
}

function disabled(): boolean {
  if (process.env.SHEETBASE_SCHEDULER_ENABLED === 'false') return true

  const inTest =
    process.env.NODE_ENV === 'test' || process.env.VITEST === 'true'

  return inTest && process.env.SHEETBASE_SCHEDULER_ENABLED !== 'true'
}

export function startEmbeddingIndexer(): void {
  if (typeof window !== 'undefined') return

  if (disabled()) return

  // SAFETY: `globalThis` is the one process object Node runs; the symbol key is

  const g = globalThis as EmbeddingIndexerFlags

  if (g[STARTED]) return
  g[STARTED] = true
  let running = false

  const tick = () => {
    if (running) return
    running = true
    void (async () => {
      const configuration = getProviderConfiguration()

      if (configuration.error || configuration.profiles.length === 0) return
      const startedAt = Date.now()
      const conn = await connectForEmbeddings()

      try {
        const result = await sweepEmbeddings(conn, configuration.profiles)

        if (result.scanned > 0) {
          logger.info('embedding sweep complete', {
            ...result,
            durationMs: Date.now() - startedAt,
          })
        }
      } finally {
        await conn.end()
      }
    })()
      .catch((cause: unknown) => {
        logger.warn('embedding sweep failed', {
          error: cause instanceof Error ? cause.message : String(cause),
        })
      })
      .finally(() => {
        running = false
      })
  }

  setTimeout(() => {
    tick()
    setInterval(tick, SWEEP_INTERVAL_MS).unref()
  }, 30_000).unref()
}
