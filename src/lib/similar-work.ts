import { MIN_SIMILARITY, toSemanticHit } from './ai-embeddings'
import type { SemanticHit, SemanticHitWire } from './ai-embeddings'
import type { DataClient } from './data-client'
import type { SearchResultType } from './search'

export const SIMILAR_WORK_TYPES = [
  'record',
  'file',
  'dataset',
  'sheet',
  'template',
  'analysis',
] as const satisfies readonly SearchResultType[]

export async function fetchSimilarWork(
  client: DataClient,
  objectType: SearchResultType,
  objectId: string,
  options: { limit?: number; types?: readonly SearchResultType[] } = {},
): Promise<SemanticHit[]> {
  const limit = options.limit ?? 6

  const raw = await client.rpc<SemanticHitWire | SemanticHitWire[] | null>(
    'similar_work',
    {
      p_object_type: objectType,
      p_object_id: objectId,
      p_limit: limit + 6,
      p_types: [...(options.types ?? SIMILAR_WORK_TYPES)],
    },
  )

  const rows = raw === null ? [] : Array.isArray(raw) ? raw : [raw]

  return rows
    .map(toSemanticHit)
    .filter(
      (hit) => hit.similarity >= MIN_SIMILARITY && hit.parentId !== objectId,
    )
    .slice(0, limit)
}
