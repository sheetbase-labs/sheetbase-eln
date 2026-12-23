import { t } from '#/copy'
import * as React from 'react'
import { Notice } from '#/components/ui/alert'
import { Badge } from '#/components/ui/badge'
import { EmptyState } from '#/components/ui/empty-state'
import { threadState } from '#/lib/comments-data'
import type {
  CommentTarget,
  CommentTargetKind,
  CommentThread as CommentThreadGroup,
  CommentWire,
} from '#/lib/comments-data'
import type { MentionCandidate } from '#/lib/mentions'
import type { SheetCommentAnchor } from '#/lib/sheet-comment-anchor'
import { cn } from '#/lib/utils'

import { useCommentActions } from './comment-actions'
import type { CommentActions } from './comment-actions'
import { useCommentThreads } from './comment-threads'
import { CommentComposer } from './comment-composer'
import { CommentThread } from './comment-thread'
import { SectionHeading } from '#/components/ui/section-heading'

export type CommentPanelProps = (
  | {
      revisionId: string
      targetKind: CommentTargetKind
      target: CommentTarget
      sheet?: never
      recordId?: never
    }
  | {
      revisionId?: never
      targetKind?: never
      target?: never
      sheet: { anchor: SheetCommentAnchor; expectedRevision: number }
      recordId?: never
    }
  | {
      recordId: string
      revisionId?: never
      targetKind?: never
      target?: never
      sheet?: never
    }
) & {
  currentUserId: string | null
  currentUserName: string

  canComment: boolean

  focusCommentId?: string

  canCreate?: boolean
  className?: string

  quiet?: boolean

  workspaceId?: string

  blockId?: string

  isTargetAvailable?: (comment: CommentWire) => boolean

  onDraftComment?: (input: {
    targetKind: CommentTargetKind
    target: CommentTarget
    body: string
  }) => void
}

function panelLabel(props: CommentPanelProps): string {
  if (props.sheet) return t('notebook.commentPanel.ariaLabel')

  if (props.recordId !== undefined)
    return t('notebook.commentPanel.ariaLabelRecordComments')

  return t('notebook.commentPanel.ariaLabelReviewComments')
}

function emptyTitle(props: CommentPanelProps): string {
  if (props.sheet) return t('notebook.commentPanel.emptySheet')

  if (props.recordId !== undefined)
    return t('notebook.commentPanel.emptyRecord')

  return t('notebook.commentPanel.emptyRevision')
}

export function CommentPanel(props: CommentPanelProps) {
  const {
    targetKind,
    sheet,
    recordId,
    currentUserId,
    currentUserName,
    canComment,
    focusCommentId,
    canCreate = true,
    className,
    quiet = false,
    blockId,
    isTargetAvailable,
    onDraftComment,
  } = props

  const panelRef = React.useRef<HTMLElement>(null)
  const focusedRequest = React.useRef({ key: '', applied: false })

  const { queryKey, commentsQuery, threads, names, mentionCandidates } =
    useCommentThreads(props)

  const actions = useCommentActions(props, mentionCandidates)

  const focusRequest = `${queryKey.join(':')}:${focusCommentId ?? ''}`
  React.useEffect(() => {
    if (focusedRequest.current.key !== focusRequest)
      focusedRequest.current = { key: focusRequest, applied: false }

    if (!focusCommentId || focusedRequest.current.applied) return

    if (!commentsQuery.data?.some((comment) => comment.id === focusCommentId))
      return

    const hit = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>('[data-comment-id]') ??
        [],
    ).find((element) => element.dataset.commentId === focusCommentId)

    if (hit) {
      hit.focus()
      focusedRequest.current.applied = true
    }
  }, [commentsQuery.data, focusCommentId, focusRequest])

  const loading = commentsQuery.isLoading
  const loadError = commentsQuery.error

  const openCount = threads.filter(
    (thread) => threadState(thread) === 'open',
  ).length

  return (
    <section
      ref={panelRef}
      aria-label={panelLabel(props)}
      className={cn('space-y-3', className)}
    >
      <CommentPanelHeader
        threads={threads.length}
        openCount={openCount}
        quiet={quiet}
      />

      {loadError ? (
        <Notice tone="bad">
          {t('notebook.commentPanel.couldNotLoadComments')}
        </Notice>
      ) : null}

      <CommentPanelThreads
        props={props}
        loading={loading}
        loadError={loadError}
        quiet={quiet}
        threads={threads}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        canComment={canComment}
        isTargetAvailable={isTargetAvailable}
        names={names}
        mentionCandidates={mentionCandidates}
        actions={actions}
      />

      {canComment && canCreate ? (
        <CommentComposer
          newBody={actions.newBody}
          onChange={actions.setNewBody}
          onSubmit={actions.handleCreate}
          pending={actions.createMutation.isPending}
          mentionCandidates={mentionCandidates}
          draft={onDraftComment !== undefined}
          target={{
            onBlock: recordId !== undefined && blockId !== undefined,
            onNotebook: recordId !== undefined && blockId === undefined,
            onSelection:
              recordId === undefined &&
              (sheet !== undefined || targetKind.startsWith('sheet_')),
          }}
        />
      ) : null}

      {actions.error ? <Notice tone="bad">{actions.error}</Notice> : null}
    </section>
  )
}

function CommentPanelHeader({
  threads,
  openCount,
  quiet,
}: {
  threads: number
  openCount: number
  quiet: boolean
}) {
  if (quiet) return null

  return (
    <SectionHeading as="h3" level="small" className="flex items-center gap-2">
      <Badge variant={openCount > 0 ? 'chg' : 'kind'}>
        {threads} {threads === 1 ? 'thread' : 'threads'}
      </Badge>
      <span className="text-caption font-normal text-fg-muted">
        {t('notebook.commentPanel.openResolved', {
          openCount,
          resolvedCount: threads - openCount,
        })}
      </span>
    </SectionHeading>
  )
}

function CommentPanelThreads({
  props,
  loading,
  loadError,
  quiet,
  threads,
  currentUserId,
  currentUserName,
  canComment,
  isTargetAvailable,
  names,
  mentionCandidates,
  actions,
}: {
  props: CommentPanelProps
  loading: boolean
  loadError: Error | null
  quiet: boolean
  threads: CommentThreadGroup[]
  currentUserId: string | null
  currentUserName: string
  canComment: boolean
  isTargetAvailable: ((comment: CommentWire) => boolean) | undefined
  names: Record<string, string>
  mentionCandidates: MentionCandidate[]
  actions: CommentActions
}) {
  if (loading) {
    return (
      <p className="text-caption text-fg-muted">
        {t('notebook.commentPanel.loadingComments')}
      </p>
    )
  }

  if (threads.length === 0) {
    if (loadError || quiet) return null

    return (
      <EmptyState
        icon="comment"
        className="py-2"
        title={emptyTitle(props)}
        description={t('notebook.commentPanel.description')}
      />
    )
  }

  return (
    <CommentThreadList
      threads={threads}
      currentUserId={currentUserId}
      currentUserName={currentUserName}
      canComment={canComment}
      isTargetAvailable={isTargetAvailable}
      names={names}
      mentionCandidates={mentionCandidates}
      replyMutation={actions.replyMutation}
      resolveMutation={actions.resolveMutation}
      reopenMutation={actions.reopenMutation}
      editMutation={actions.editMutation}
      deleteMutation={actions.deleteMutation}
    />
  )
}

function CommentThreadList({
  threads,
  currentUserId,
  currentUserName,
  canComment,
  isTargetAvailable,
  names,
  mentionCandidates,
  replyMutation,
  resolveMutation,
  reopenMutation,
  editMutation,
  deleteMutation,
}: {
  threads: CommentThreadGroup[]
  currentUserId: string | null
  currentUserName: string
  canComment: boolean
  isTargetAvailable?: ((comment: CommentWire) => boolean) | undefined
  names: Record<string, string>
  mentionCandidates: MentionCandidate[]
  replyMutation: CommentActions['replyMutation']
  resolveMutation: CommentActions['resolveMutation']
  reopenMutation: CommentActions['reopenMutation']
  editMutation: CommentActions['editMutation']
  deleteMutation: CommentActions['deleteMutation']
}) {
  return (
    <ol className="space-y-4">
      {threads.map((thread) => (
        <CommentThread
          key={thread.root.id}
          root={thread.root}
          replies={thread.replies}
          resolved={threadState(thread) === 'resolved'}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          canComment={canComment}
          targetUnavailable={
            isTargetAvailable ? !isTargetAvailable(thread.root) : false
          }
          onReply={async (parentId, body) => {
            await replyMutation.mutateAsync({ parentId, body })
          }}
          onResolve={async (commentId) => {
            await resolveMutation.mutateAsync(commentId)
          }}
          onReopen={async (commentId) => {
            await reopenMutation.mutateAsync(commentId)
          }}
          onEdit={async (commentId, body) => {
            await editMutation.mutateAsync({ commentId, body })
          }}
          onDelete={async (commentId) => {
            await deleteMutation.mutateAsync(commentId)
          }}
          names={names}
          mentionCandidates={mentionCandidates}
          pendingReplyId={
            replyMutation.isPending ? replyMutation.variables.parentId : null
          }
        />
      ))}
    </ol>
  )
}
