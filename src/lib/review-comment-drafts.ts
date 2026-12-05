import * as React from 'react'
import { z } from 'zod'
import { toJson } from '#/lib/json'

import type { CommentTarget, CommentTargetKind } from './comments-data'
import type { DataClient } from './data-client'
import { pipelineJsonValueSchema } from './pipelines/types'
import type {
  ReviewDecisionInput,
  ReviewDecisionResult,
} from './review-workspace'

const COMMENT_TARGET_KINDS = [
  'revision',
  'block',
  'table_region',
  'diff',
  'record',
  'sheet_cell',
  'sheet_row',
  'sheet_range',
] as const satisfies readonly CommentTargetKind[]

const storedDraftSchema = z.object({
  id: z.string(),
  targetKind: z.enum(COMMENT_TARGET_KINDS),
  target: z.looseObject({
    blockId: z.string().optional(),
    tableId: z.string().optional(),
    rowId: z.string().optional(),
    columnId: z.string().optional(),
    instanceId: z.string().optional(),
    rowKeys: z.array(z.string()).optional(),
    fieldIds: z.array(z.string()).optional(),
    comparisonRevisionId: z.string().optional(),
    changeId: z.string().optional(),
    area: z.string().optional(),
    identity: z.string().optional(),
  }),
  body: z.string(),
  createdAt: z.string(),
})

export interface ReviewCommentDraft {
  id: string
  targetKind: CommentTargetKind
  target: CommentTarget
  body: string
  createdAt: string
}

export function draftCommentCount(drafts: ReviewCommentDraft[]): number {
  return drafts.length
}

export function returnWithCommentsLabel(count: number): string {
  if (count <= 0) return 'Return with comments'

  return `Return with ${count} comment${count === 1 ? '' : 's'}`
}

export function newDraft(
  input: {
    targetKind: CommentTargetKind
    target: CommentTarget
    body: string
  },
  now: () => string = () => new Date().toISOString(),
  generateId: () => string = defaultDraftId,
): ReviewCommentDraft {
  return {
    id: generateId(),
    targetKind: input.targetKind,
    target: input.target,
    body: input.body.trim(),
    createdAt: now(),
  }
}

export function addDraft(
  drafts: ReviewCommentDraft[],
  draft: ReviewCommentDraft,
): ReviewCommentDraft[] {
  if (!draft.body.trim()) return drafts

  return [...drafts, draft]
}

export function updateDraftBody(
  drafts: ReviewCommentDraft[],
  id: string,
  body: string,
): ReviewCommentDraft[] {
  return drafts.map((draft) => (draft.id === id ? { ...draft, body } : draft))
}

export function removeDraft(
  drafts: ReviewCommentDraft[],
  id: string,
): ReviewCommentDraft[] {
  return drafts.filter((draft) => draft.id !== id)
}

function defaultDraftId(): string {
  try {
    return `draft-${globalThis.crypto.randomUUID()}`
  } catch {
    return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  }
}

export interface DraftStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

export function draftStorageKey(revisionId: string, userId: string): string {
  return `sheetbase:review-comment-drafts:${revisionId}:${userId}`
}

function resolveDraftStorage(): DraftStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function loadDrafts(
  storage: DraftStorage | null,
  revisionId: string,
  userId: string,
): ReviewCommentDraft[] {
  if (!storage) return []
  const raw = storage.getItem(draftStorageKey(revisionId, userId))

  if (!raw) return []

  try {
    const parsed = z.array(storedDraftSchema).safeParse(JSON.parse(raw))

    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

export function saveDrafts(
  storage: DraftStorage | null,
  revisionId: string,
  userId: string,
  drafts: ReviewCommentDraft[],
): void {
  if (!storage) return
  storage.setItem(draftStorageKey(revisionId, userId), JSON.stringify(drafts))
}

export function clearDrafts(
  storage: DraftStorage | null,
  revisionId: string,
  userId: string,
): void {
  if (!storage) return
  storage.removeItem(draftStorageKey(revisionId, userId))
}

export interface ReturnWithCommentsResult {
  decision: ReviewDecisionResult
  publishedCommentIds: string[]
}

export async function returnWithDraftComments(
  client: DataClient,
  input: {
    revisionId: string
    drafts: ReviewCommentDraft[]
    decision: ReviewDecisionInput
  },
): Promise<ReturnWithCommentsResult> {
  const result = await client.rpc<{
    decision: ReviewDecisionResult
    commentIds: string[]
  }>('return_revision_with_comments', {
    p_submission_id: input.decision.submissionId,
    p_note: input.decision.note ?? null,
    p_expected_state: input.decision.expectedState ?? 'submitted',
    p_expected_revision_digest: input.decision.expectedRevisionDigest,
    p_comments: pipelineJsonValueSchema.parse(
      toJson(
        input.drafts.map((draft) => ({
          targetKind: draft.targetKind,
          target: draft.target,
          body: draft.body,
        })),
      ),
    ),
  })

  return {
    decision: result.decision,
    publishedCommentIds: result.commentIds,
  }
}

export interface ReviewCommentDrafts {
  drafts: ReviewCommentDraft[]
  count: number
  addDraft: (input: {
    targetKind: CommentTargetKind
    target: CommentTarget
    body: string
  }) => ReviewCommentDraft | null
  updateBody: (id: string, body: string) => void
  remove: (id: string) => void
  clear: () => void
}

export function useReviewCommentDrafts({
  revisionId,
  userId,
  enabled,
}: {
  revisionId: string
  userId: string
  enabled: boolean
}): ReviewCommentDrafts {
  const [drafts, setDrafts] = React.useState<ReviewCommentDraft[]>([])
  const storageKey = draftStorageKey(revisionId, userId)
  const hydratedKey = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (!enabled || hydratedKey.current !== storageKey) return
    saveDrafts(resolveDraftStorage(), revisionId, userId, drafts)
  }, [revisionId, userId, enabled, storageKey, drafts])

  React.useEffect(() => {
    setDrafts(
      enabled ? loadDrafts(resolveDraftStorage(), revisionId, userId) : [],
    )
    hydratedKey.current = enabled ? storageKey : null
  }, [revisionId, userId, enabled, storageKey])

  const add = React.useCallback(
    (input: {
      targetKind: CommentTargetKind
      target: CommentTarget
      body: string
    }) => {
      if (!input.body.trim()) return null
      const draft = newDraft(input)
      setDrafts((current) => addDraft(current, draft))

      return draft
    },
    [],
  )

  const updateBody = React.useCallback((id: string, body: string) => {
    setDrafts((current) => updateDraftBody(current, id, body))
  }, [])

  const remove = React.useCallback((id: string) => {
    setDrafts((current) => removeDraft(current, id))
  }, [])

  const clear = React.useCallback(() => {
    setDrafts([])
    clearDrafts(resolveDraftStorage(), revisionId, userId)
  }, [revisionId, userId])

  return {
    drafts,
    count: draftCommentCount(drafts),
    addDraft: add,
    updateBody,
    remove,
    clear,
  }
}
