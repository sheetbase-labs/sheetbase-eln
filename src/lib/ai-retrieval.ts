import { assembleAiContext } from './ai-context'
import type {
  AiContextActor,
  AiContextBudgets,
  AiContextEnvelope,
  AiContextOmission,
  AiFreshness,
  AiObjectRef,
  AiObjectRefKind,
} from './ai-context'
import { z } from 'zod'

import type { DataClient } from './data-client'
import { executeSearch } from './search'
import type { RpcSearchResult, SearchResultType } from './search'

export type AiCitationKind = SearchResultType

export const DEFAULT_AI_RETRIEVAL_LIMIT = 10

export const MAX_AI_RETRIEVAL_LIMIT = 50

const requiredText = z.string().min(1)

const askedText = z.string().trim().min(1)

export interface AiCitation {
  kind: AiCitationKind

  stableId: string

  identifier: string

  recordKind: string
  title: string

  deepLink: string

  versionPin: string | null

  freshness: AiFreshness

  archived: boolean

  matchedContext: string

  matchedField: string

  rank: number
}

export interface AiRetrievalScope {
  workspaceId: string
  projectId?: string | null
  resultType?: SearchResultType
  kind?: string
  status?: string
  ownerId?: string

  limit?: number
}

export interface AiRetrievalResult {
  citations: AiCitation[]

  totalCount: number
  hasMore: boolean
}

export function toAiCitation(result: RpcSearchResult): AiCitation {
  return {
    kind: result.resultType,
    stableId: result.recordId,
    identifier: result.identifier,
    recordKind: result.kind,
    title: result.title,
    deepLink: result.deepLink,
    versionPin: null,
    freshness: 'live',
    archived: result.archived,
    matchedContext: result.matchedContext,
    matchedField: result.matchedField,
    rank: result.rank,
  }
}

function resolveLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_AI_RETRIEVAL_LIMIT
  }

  return Math.min(MAX_AI_RETRIEVAL_LIMIT, Math.max(1, Math.floor(limit)))
}

export async function retrieveForAi(
  client: DataClient,
  actor: AiContextActor | null | undefined,
  query: string,
  scope: AiRetrievalScope | null | undefined,
): Promise<AiRetrievalResult> {
  const actorId = requiredText.safeParse(actor?.id).data

  if (!actorId) {
    throw new Error('retrieveForAi: actor with a non-empty id is required')
  }

  const workspaceId = requiredText.safeParse(scope?.workspaceId).data

  if (!scope || !workspaceId) {
    throw new Error(
      'retrieveForAi: scope.workspaceId is required (fail closed)',
    )
  }

  const asked = askedText.safeParse(query).data

  if (!asked) {
    throw new Error('retrieveForAi: a non-empty query is required')
  }

  const limit = resolveLimit(scope.limit)

  const results = await executeSearch(client, {
    query: asked.trim(),
    projectId: scope.projectId ?? undefined,
    kind: scope.kind,
    status: scope.status,
    ownerId: scope.ownerId,
    resultType: scope.resultType,
    limit,
    offset: 0,
  })

  const citations = results.map(toAiCitation)
  const totalCount = results.length > 0 ? results[0].totalCount : 0

  return {
    citations,
    totalCount,
    hasMore: totalCount > citations.length,
  }
}

export function citationToObjectRef(citation: AiCitation): AiObjectRef | null {
  const kind: AiObjectRefKind | null =
    citation.kind === 'record' || citation.kind === 'file'
      ? 'record'
      : citation.kind === 'dataset'
        ? 'dataset'
        : citation.kind === 'sheet'
          ? 'sheet'
          : null

  if (!kind) return null

  return { kind, id: citation.stableId }
}

function unsupportedCitationOmission(citation: AiCitation): AiContextOmission {
  return {
    kind: citation.kind,
    id: citation.stableId,
    reason: 'unsupported_kind',
    detail:
      `${citation.kind} ${citation.stableId} '${citation.title}' has no envelope object kind; ` +
      'cited with its deep link but not summarised (supported: record, notebook, sheet, dataset, analysis)',
  }
}

export interface AssembleGroundedContextInput {
  workspaceId: string
  projectId?: string | null

  query: string
  resultType?: SearchResultType
  kind?: string
  status?: string
  ownerId?: string
  limit?: number
  budgets?: Partial<AiContextBudgets>
}

export interface GroundedContext {
  envelope: AiContextEnvelope

  citations: AiCitation[]
  totalCount: number
  hasMore: boolean
}

export async function assembleGroundedContext(
  client: DataClient,
  actor: AiContextActor,
  input: AssembleGroundedContextInput,
): Promise<GroundedContext> {
  const retrieved = await retrieveForAi(client, actor, input.query, {
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    resultType: input.resultType,
    kind: input.kind,
    status: input.status,
    ownerId: input.ownerId,
    limit: input.limit,
  })

  const refs: AiObjectRef[] = []
  const unsupportedOmissions: AiContextOmission[] = []

  for (const citation of retrieved.citations) {
    const ref = citationToObjectRef(citation)

    if (ref) refs.push(ref)
    else unsupportedOmissions.push(unsupportedCitationOmission(citation))
  }

  const envelope = await assembleAiContext(client, actor, {
    workspaceId: input.workspaceId,
    projectId: input.projectId,
    objectRefs: refs,
    budgets: input.budgets,
  })

  envelope.omissions.push(...unsupportedOmissions)

  return {
    envelope,
    citations: retrieved.citations,
    totalCount: retrieved.totalCount,
    hasMore: retrieved.hasMore,
  }
}
