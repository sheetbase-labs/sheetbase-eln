import { t } from '#/copy'
import * as React from 'react'

import { Icon } from '#/components/icons'
import { Avatar } from '#/components/ui/avatar'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import type { CommentTargetKind, CommentWire } from '#/lib/comments-data'
import type { MentionCandidate } from '#/lib/mentions'

import { SuggestionBody } from './suggestion-body'
import { MentionTextarea } from './mention-textarea'
import { ConfirmPrompt } from '#/components/ui/confirm-prompt'
import { formatAgo } from '#/lib/format-date'
import { Card } from '#/components/ui/card'

export interface CommentThreadProps {
  root: CommentWire
  replies: CommentWire[]
  resolved: boolean

  currentUserId: string | null
  currentUserName: string

  canComment: boolean
  onReply: (parentId: string, body: string) => Promise<void>
  onResolve: (commentId: string) => Promise<void>
  onReopen: (commentId: string) => Promise<void>

  onEdit?: (commentId: string, body: string) => Promise<void>

  onDelete?: (commentId: string) => Promise<void>
  pendingReplyId?: string | null
  targetUnavailable?: boolean

  names?: Record<string, string>

  mentionCandidates?: readonly MentionCandidate[]
}

const NO_MENTIONS: readonly MentionCandidate[] = []

const TARGET_KIND_LABEL: Record<CommentTargetKind, string> = {
  revision: t('notebook.commentThread.wholeRevision'),
  block: t('notebook.commentThread.block'),
  record: t('notebook.commentThread.wholeNotebook'),
  table_region: t('notebook.commentThread.tableRegion'),
  diff: t('notebook.commentThread.diff'),
  sheet_cell: t('notebook.commentThread.sheetCell'),
  sheet_row: t('notebook.commentThread.sheetRow'),
  sheet_range: t('notebook.commentThread.sheetRange'),
}

function authorLabel(
  authorUserId: string | null,
  currentUserId: string | null,
  currentUserName: string,
  names?: Record<string, string>,
): string {
  if (authorUserId === null) return t('notebook.commentThread.deletedUser')

  if (currentUserId !== null && authorUserId === currentUserId) {
    return currentUserName
  }

  return names?.[authorUserId] ?? t('notebook.commentThread.reviewer')
}

function describeTarget(
  kind: CommentTargetKind,
  target: CommentWire['target'],
): string {
  if (kind === 'revision') return TARGET_KIND_LABEL.revision

  if (kind === 'record') return TARGET_KIND_LABEL.record

  if (kind === 'block') return TARGET_KIND_LABEL.block

  if (kind === 'sheet_cell' || kind === 'sheet_row' || kind === 'sheet_range') {
    const rows = t('common.counts.rows', { count: target.rowKeys?.length ?? 0 })

    const fields = t('notebook.commentThread.fields', {
      count: target.fieldIds?.length ?? 0,
    })

    return `${TARGET_KIND_LABEL[kind]} · ${rows}${kind === 'sheet_row' ? '' : ` · ${fields}`}`
  }

  if (kind === 'table_region') {
    const parts = [target.tableId, target.rowId, target.columnId].filter(
      (value): value is string => value !== undefined && value.length > 0,
    )

    return `${TARGET_KIND_LABEL.table_region} ${parts.join(' · ')}`.trim()
  }

  return `${TARGET_KIND_LABEL.diff} ${target.changeId ?? ''}`.trim()
}

function CommentEditForm({
  comment,
  mentionCandidates,
  onEdit,
  onDone,
}: {
  comment: CommentWire
  mentionCandidates: readonly MentionCandidate[]
  onEdit?: (commentId: string, body: string) => Promise<void>
  onDone: () => void
}) {
  const [typed, setDraft] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const draft = typed ?? comment.body

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const body = draft.trim()

    if (!body || !onEdit || saving) return
    setSaving(true)

    try {
      await onEdit(comment.id, body)
      onDone()
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="mt-2 space-y-2">
      <MentionTextarea
        className="min-h-[60px] w-full rounded-md border border-border bg-surface px-3 py-2 placeholder:text-fg-faint text-caption leading-5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        value={draft}
        onChange={setDraft}
        candidates={mentionCandidates}
        aria-label={t('notebook.commentThread.editBody')}
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={!draft.trim() || saving}>
          {t('common.actions.save')}
        </Button>
        <Button type="button" variant="quiet" size="sm" onClick={onDone}>
          {t('common.actions.cancel')}
        </Button>
      </div>
    </form>
  )
}

function CommentActions({
  onEdit,
  onDelete,
}: {
  onEdit?: () => void
  onDelete?: () => Promise<void>
}) {
  const [confirmingDelete, setConfirmingDelete] = React.useState(false)

  return (
    <>
      <div className="mt-1 flex items-center gap-1">
        {onEdit ? (
          <Button variant="quiet" size="sm" onClick={onEdit}>
            {t('notebook.commentThread.edit')}
          </Button>
        ) : null}
        {onDelete ? (
          <Button
            variant="quiet"
            size="sm"
            onClick={() => setConfirmingDelete(true)}
          >
            {t('notebook.commentThread.delete')}
          </Button>
        ) : null}
      </div>
      {confirmingDelete && onDelete ? (
        <ConfirmPrompt
          message={t('notebook.commentThread.confirmDelete')}
          confirmLabel={t('notebook.commentThread.delete')}
          variant="danger-fill"
          onConfirm={() => {
            setConfirmingDelete(false)
            void onDelete()
          }}
          onClose={() => setConfirmingDelete(false)}
        />
      ) : null}
    </>
  )
}

function CommentHeader({
  comment,
  label,
  deletedUser,
  removed,
}: {
  comment: CommentWire
  label: string
  deletedUser: boolean
  removed: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="inline-flex items-center gap-2">
        <Avatar
          name={label}
          userId={comment.author_user_id}
          initials={deletedUser ? '?' : undefined}
          size="sm"
          className={deletedUser ? 'bg-surface-muted text-fg-muted' : undefined}
        />
        <span className="text-caption font-medium">{label}</span>
      </span>
      <span className="text-caption text-fg-muted">
        {formatAgo(comment.created_at)}
        {comment.edited_at && !removed
          ? ` · ${t('notebook.commentThread.edited')}`
          : ''}
      </span>
    </div>
  )
}

function CommentBody({
  comment,
  removed,
}: {
  comment: CommentWire
  removed: boolean
}) {
  return (
    <p
      className={
        removed
          ? 'mt-2 break-words text-prose leading-6 text-fg-muted italic'
          : 'mt-2 break-words text-prose leading-6 text-fg whitespace-pre-wrap'
      }
    >
      {removed ? (
        t('notebook.commentThread.deleted')
      ) : (
        <SuggestionBody body={comment.body} />
      )}
    </p>
  )
}

function CommentRow({
  comment,
  currentUserId,
  currentUserName,
  names,
  onEdit,
  onDelete,
  mentionCandidates,
}: {
  comment: CommentWire
  currentUserId: string | null
  currentUserName: string
  names?: Record<string, string>
  onEdit?: (commentId: string, body: string) => Promise<void>
  onDelete?: (commentId: string) => Promise<void>
  mentionCandidates: readonly MentionCandidate[]
}) {
  const [editing, setEditing] = React.useState(false)

  const label = authorLabel(
    comment.author_user_id,
    currentUserId,
    currentUserName,
    names,
  )

  const deletedUser = comment.author_user_id === null
  const removed = Boolean(comment.deleted_at)

  const own =
    currentUserId !== null &&
    comment.author_user_id === currentUserId &&
    !removed

  return (
    <Card
      render={<article />}
      data-comment-id={comment.id}
      tabIndex={-1}
      className="focus-visible:outline-2 focus-visible:outline-ring"
    >
      <CommentHeader
        comment={comment}
        label={label}
        deletedUser={deletedUser}
        removed={removed}
      />
      {editing ? (
        <CommentEditForm
          comment={comment}
          mentionCandidates={mentionCandidates}
          onEdit={onEdit}
          onDone={() => setEditing(false)}
        />
      ) : (
        <CommentBody comment={comment} removed={removed} />
      )}
      {own && !editing && (onEdit || onDelete) ? (
        <CommentActions
          onEdit={onEdit ? () => setEditing(true) : undefined}
          onDelete={onDelete ? () => onDelete(comment.id) : undefined}
        />
      ) : null}
    </Card>
  )
}

export function CommentThread({
  root,
  replies,
  resolved,
  currentUserId,
  currentUserName,
  canComment,
  onReply,
  onResolve,
  onReopen,
  onEdit,
  onDelete,
  pendingReplyId,
  targetUnavailable = false,
  names,
  mentionCandidates = NO_MENTIONS,
}: CommentThreadProps) {
  const [replyBody, setReplyBody] = React.useState('')
  const [showReply, setShowReply] = React.useState(false)
  const targetLabel = describeTarget(root.target_kind, root.target)

  async function handleReply(event: React.FormEvent) {
    event.preventDefault()
    const body = replyBody.trim()

    if (!body) return
    await onReply(root.id, body)
    setReplyBody('')
    setShowReply(false)
  }

  return (
    <li className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={resolved ? 'add' : 'kind'}>
          {resolved ? (
            <>
              <Icon name="checkCircle" className="size-3" aria-hidden="true" />
              {t('notebook.commentThread.resolved')}
            </>
          ) : (
            <>
              <Icon name="comment" className="size-3" aria-hidden="true" />
              {t('common.actions.open')}
            </>
          )}
        </Badge>
        <span className="text-caption text-fg-muted">
          {t('notebook.commentThread.anchoredToTargetlabel', { targetLabel })}
        </span>
      </div>
      {targetUnavailable ? (
        <p className="text-caption text-fg-muted">
          {t('notebook.commentThread.originalTargetUnavailableIn')}
        </p>
      ) : null}

      <CommentRow
        comment={root}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        names={names}
        onEdit={onEdit}
        onDelete={onDelete}
        mentionCandidates={mentionCandidates}
      />

      {replies.length > 0 ? (
        <div className="relative space-y-2 pl-5">
          {/* vertical connector line aligned with avatar center */}
          <div className="absolute bottom-3 left-2 top-0 w-px bg-border" />
          <ol className="space-y-2">
            {replies.map((reply) => (
              <li key={reply.id} className="relative">
                {/* horizontal stub from vertical line to card */}
                <div className="absolute -left-3 top-4 h-px w-3 bg-border" />
                <CommentRow
                  comment={reply}
                  currentUserId={currentUserId}
                  currentUserName={currentUserName}
                  names={names}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  mentionCandidates={mentionCandidates}
                />
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {canComment ? (
        <div className="flex flex-wrap items-center gap-2">
          {!resolved ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onResolve(root.id)}
              aria-label={t('notebook.commentThread.ariaLabel')}
            >
              <Icon name="checkCircle" className="size-3" aria-hidden="true" />
              {t('notebook.commentThread.resolve')}
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onReopen(root.id)}
              aria-label={t('notebook.commentThread.ariaLabelReopenThread')}
            >
              <Icon name="rotateCcw" className="size-3" aria-hidden="true" />
              {t('notebook.commentThread.reopen')}
            </Button>
          )}
          {!showReply ? (
            <Button
              variant="quiet"
              size="sm"
              onClick={() => setShowReply(true)}
              aria-label={t('notebook.commentThread.ariaLabelReplyToThread')}
            >
              {t('notebook.commentThread.reply')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {showReply && canComment ? (
        <form onSubmit={handleReply} className="space-y-2 pl-5">
          <MentionTextarea
            className="min-h-[60px] w-full rounded-md border border-border bg-surface px-3 py-2 placeholder:text-fg-faint text-caption leading-5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            placeholder={t('notebook.commentThread.placeholder')}
            value={replyBody}
            onChange={setReplyBody}
            candidates={mentionCandidates}
            aria-label={t('notebook.commentThread.ariaLabelReplyBody')}
          />
          <div className="flex items-center gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={!replyBody.trim() || pendingReplyId === root.id}
            >
              {t('notebook.commentThread.sendReply')}
            </Button>
            <Button
              type="button"
              variant="quiet"
              size="sm"
              onClick={() => {
                setShowReply(false)
                setReplyBody('')
              }}
            >
              {t('common.actions.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  )
}
