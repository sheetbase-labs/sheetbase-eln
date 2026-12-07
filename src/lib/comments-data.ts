import { z } from 'zod'
import type { DataClient } from './data-client'
import { sheetCommentAnchorSchema } from './sheet-comment-anchor'
import type { SheetCommentAnchor } from './sheet-comment-anchor'
import { pipelineJsonObjectSchema } from './pipelines/types'
import { toJson } from '#/lib/json'

export type CommentTargetKind =
  | 'revision'
  | 'block'
  | 'table_region'
  | 'diff'
  | 'record'
  | SheetCommentAnchor['targetKind']

export interface CommentTarget {
  blockId?: string
  tableId?: string
  rowId?: string
  columnId?: string
  instanceId?: string
  rowKeys?: string[]
  fieldIds?: string[]

  comparisonRevisionId?: string

  changeId?: string
  area?: string
  identity?: string
}

const commentTargetSchema = z
  .looseObject({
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
  })
  .catch({})

export interface CommentWire {
  id: string
  workspace_id: string
  revision_id: string | null
  record_id: string | null
  sheet_instance_id: string | null
  root_id: string
  parent_id: string | null
  target_kind: CommentTargetKind
  target: CommentTarget
  body: string
  mentions: string[]
  state: 'open' | 'resolved'
  resolved_at: string | null
  resolved_by_user_id: string | null
  author_user_id: string | null
  created_at: string
  updated_at: string
  edited_at?: string | null
  deleted_at?: string | null
}

export interface CreateCommentInput {
  revisionId: string
  targetKind: CommentTargetKind
  target: CommentTarget
  body: string
  mentions?: string[]
}

export interface CommentMutationResult {
  id: string
  revisionId: string | null
  sheetInstanceId?: string | null
  rootId: string
  parentId: string | null
  targetKind: CommentTargetKind
  target: CommentTarget
  body: string
  mentions: string[]
  state: 'open' | 'resolved'
  authorUserId: string | null
  createdAt: string
}

export interface ResolveThreadResult {
  id: string
  state: 'open' | 'resolved'
  resolvedByUserId: string | null
  resolvedAt: string | null
}

export const commentsQueryKeys = {
  forRevision: (revisionId: string) =>
    ['comments', 'revision', revisionId] as const,
  forRecord: (recordId: string) => ['comments', 'record', recordId] as const,
  forSheet: (instanceId: string) => ['comments', 'sheet', instanceId] as const,
}

export function fetchCommentsForRevision(
  client: DataClient,
  revisionId: string,
): Promise<CommentWire[]> {
  return client
    .list<CommentWire>(
      'comments',
      `?revision_id=eq.${revisionId}&order=created_at.asc`,
    )
    .then((rows) => rows.map(normaliseComment))
}

export function fetchCommentsForSheet(
  client: DataClient,
  instanceId: string,
): Promise<CommentWire[]> {
  return client
    .list<CommentWire>(
      'comments',
      `?sheet_instance_id=eq.${instanceId}&revision_id=is.null&order=created_at.asc`,
    )
    .then((rows) => rows.map(normaliseComment))
}

export function fetchCommentsForRecord(
  client: DataClient,
  recordId: string,
): Promise<CommentWire[]> {
  return client
    .rpc<CommentWire[]>('record_comments', { p_record_id: recordId })
    .then((rows) => rows.map(normaliseComment))
}

export function createSheetComment(
  client: DataClient,
  input: {
    anchor: SheetCommentAnchor
    expectedRevision: number
    body: string
    mentions?: string[]
  },
): Promise<CommentMutationResult> {
  const anchor = sheetCommentAnchorSchema.parse(input.anchor)

  return client.rpc('create_sheet_comment', {
    p_instance_id: anchor.target.instanceId,
    p_expected_instance_revision: input.expectedRevision,
    p_target_kind: anchor.targetKind,
    p_target: anchor.target,
    p_body: input.body,
    p_mentions: input.mentions ?? [],
  })
}

export function createComment(
  client: DataClient,
  input: CreateCommentInput,
): Promise<CommentMutationResult> {
  return client.rpc('create_comment', {
    p_revision_id: input.revisionId,
    p_target_kind: input.targetKind,
    p_target: pipelineJsonObjectSchema.parse(toJson(input.target)),
    p_body: input.body,
    p_mentions: input.mentions ?? [],
  })
}

export function createRecordComment(
  client: DataClient,
  input: {
    recordId: string
    blockId?: string
    body: string
    mentions?: string[]
  },
): Promise<CommentMutationResult> {
  return client.rpc('create_record_comment', {
    p_record_id: input.recordId,
    p_target_kind: input.blockId ? 'block' : 'record',
    p_target: input.blockId ? { blockId: input.blockId } : {},
    p_body: input.body,
    p_mentions: input.mentions ?? [],
  })
}

export function replyToComment(
  client: DataClient,
  parentId: string,
  body: string,
  mentions?: string[],
): Promise<CommentMutationResult> {
  return client.rpc('reply_to_comment', {
    p_parent_id: parentId,
    p_body: body,
    p_mentions: mentions ?? [],
  })
}

export function resolveCommentThread(
  client: DataClient,
  commentId: string,
): Promise<ResolveThreadResult> {
  return client.rpc('resolve_comment_thread', { p_comment_id: commentId })
}

export function reopenCommentThread(
  client: DataClient,
  commentId: string,
): Promise<ResolveThreadResult> {
  return client.rpc('reopen_comment_thread', { p_comment_id: commentId })
}

export function editComment(
  client: DataClient,
  commentId: string,
  body: string,
  mentions?: string[],
): Promise<CommentMutationResult> {
  return client.rpc('edit_comment', {
    p_comment_id: commentId,
    p_body: body,
    p_mentions: mentions ?? [],
  })
}

export function deleteComment(
  client: DataClient,
  commentId: string,
): Promise<{ id: string; deletedAt: string }> {
  return client.rpc('delete_comment', { p_comment_id: commentId })
}

export interface CommentThread {
  root: CommentWire
  replies: CommentWire[]
}

export function groupCommentsIntoThreads(rows: CommentWire[]): CommentThread[] {
  const roots: CommentWire[] = []
  const repliesByRoot = new Map<string, CommentWire[]>()

  for (const row of rows) {
    if (row.parent_id === null) {
      roots.push(row)
    } else {
      const rootId = row.root_id
      const list = repliesByRoot.get(rootId) ?? []
      list.push(row)
      repliesByRoot.set(rootId, list)
    }
  }

  roots.sort((a, b) => a.created_at.localeCompare(b.created_at))

  return roots.map((root) => ({
    root: normaliseComment(root),
    replies: (repliesByRoot.get(root.id) ?? [])
      .slice()
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((reply) => normaliseComment(reply)),
  }))
}

export function threadState(thread: CommentThread): 'open' | 'resolved' {
  return thread.root.state
}

function normaliseComment(row: CommentWire): CommentWire {
  return {
    ...row,
    target: commentTargetSchema.parse(row.target),
  }
}
