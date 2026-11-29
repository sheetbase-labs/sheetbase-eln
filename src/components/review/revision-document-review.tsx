/**
 * R5-NOTE-01 — the annotated document reading surface.
 *
 * A reviewer reads the frozen submitted revision as the document it is: the
 * notebook's own blocks in order, change marks (Δ) in the gutter, inline
 * insertions and deletions, change cards inside the block they belong to, and
 * the anchored comments beside the text they are about.
 *
 * Everything rendered here comes from two immutable inputs: the revision's
 * frozen `canonical_snapshot` and the REV-003 diff against the selected
 * comparison revision. Nothing re-reads the live record, the live Sheet or the
 * live protocol: block types whose preview would fetch live content render the
 * frozen facts the snapshot carries instead and say so.
 *
 * The change list (`RevisionDiffReview`) stays available alongside this view;
 * neither replaces the other.
 */
import * as React from 'react'
import { z } from 'zod'

import { BlockPreview } from '#/components/notebook/block-preview'
import { FrozenSheetEvidencePanel } from '#/components/notebook/notebook-sheet-block'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import { useRegisterShortcuts } from '#/components/shortcuts/shortcut-provider'
import { reviewShortcuts } from '#/lib/shortcut-scopes'
import type {
  CommentTarget,
  CommentTargetKind,
  CommentWire,
} from '#/lib/comments-data'
import type { NotebookBlock } from '#/lib/notebook-data'
import type {
  CanonicalRevisionEntity,
  CanonicalRevisionEnvelope,
  RevisionChange,
} from '#/lib/revision-diff'
import {
  ORPHAN_REASON_TEXT,
  buildRevisionDocument,
  isPlaced,
  placeDocumentComments,
} from '#/lib/revision-document'
import type {
  DocumentBlockEntry,
  DocumentCommentAnchor,
  DocumentLocation,
  RevisionDocument,
} from '#/lib/revision-document'
import type {
  SheetCommentAnchor,
  SuggestedEdit,
} from '#/lib/sheet-comment-anchor'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

import { KindBadge, ChangeCard } from './revision-diff-review'
import { focusChange } from './review-focus'
import { SuggestionBody } from '#/components/comments/suggestion-body'

/** A comment target a reviewer can create from the document itself. */
export interface DocumentAnchorTarget {
  targetKind: CommentTargetKind
  target: CommentTarget
  /** Set when the reviewer is suggesting words in place of these. */
  suggest?: SuggestedEdit
}

export interface RevisionDocumentReviewProps {
  /** The frozen revision that is rendered — never a live document. */
  after: CanonicalRevisionEnvelope
  /** The revision the marks are computed against; null for a first submission. */
  before?: CanonicalRevisionEnvelope | null
  /** Revision id of `after`; a comment anchored elsewhere is never re-anchored. */
  revisionId?: string | null
  /** The comparison revision the marks were computed against. */
  comparisonRevisionId?: string | null
  /** Every comment fetched for the revision (roots and replies). */
  comments?: readonly CommentWire[]
  /** A comment to reveal when the route deep-links to it. */
  focusCommentId?: string
  /** Comment → comments panel: open this thread beside the document. */
  onOpenComment?: (commentId: string) => void
  /** Start a comment anchored to a block or a change. */
  onCommentTarget?: (target: DocumentAnchorTarget) => void
  /** Start a comment on a frozen Sheet selection (the grid supplies the anchor). */
  onSheetCommentTarget?: (
    anchor: SheetCommentAnchor,
    suggest?: SuggestedEdit,
  ) => void
  /** Human label for a revision id (for comments anchored to earlier rounds). */
  revisionLabels?: ReadonlyMap<string, string>
  /**
   * Whether the change marks show. Held by the page (its Whole record /
   * Changes switch) when given; otherwise the document keeps its own switch.
   */
  marks?: boolean
  /**
   * Threads read in a margin beside the document instead of under the block
   * they belong to, so the blocks carry only a count where one exists.
   */
  commentsInMargin?: boolean
  /** Something to say under a block, such as a failed check about it. */
  renderBlockNote?: (blockId: string) => React.ReactNode
  className?: string
}

/**
 * Block types whose preview resolves content at read time. A frozen revision
 * must not trigger those reads, so the document renders the frozen payload
 * facts for them instead.
 */
const LIVE_PREVIEW_BLOCK_TYPES = new Set([
  'sheet',
  'file',
  'protocol_reference',
  'pipeline_output',
  'analysis',
  'plate_run',
])

function isEntity(value: unknown): value is CanonicalRevisionEntity {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Approved native object predicate: retain non-array class/inherited/accessor payloads without reconstruction or full payload validation.
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: CanonicalRevisionEntity[string]): string | null {
  const parsed = z.string().safeParse(value)

  return parsed.success && parsed.data.trim().length > 0
    ? parsed.data.trim()
    : null
}

const frozenScalar = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
  z.boolean(),
])

function fieldValue(value: CanonicalRevisionEntity[string]): string | null {
  const asText = text(value)

  if (asText) return asText

  const parsed = frozenScalar.safeParse(value)

  if (parsed.success) return String(parsed.data)

  return null
}

/** Adapt a frozen canonical block to the notebook's read-only preview shape. */
function toPreviewBlock(
  block: CanonicalRevisionEntity,
  recordId: string,
): NotebookBlock {
  const payload = isEntity(block.payload) ? block.payload : {}

  return {
    id: String(block.id),
    recordId,
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Approved native discriminator: preserve the original check and second getter read, not validation of that second value.
    type: typeof block.type === 'string' ? block.type : 'unknown',
    payload,
    payloadSchemaVersion:
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Approved native number acceptance includes NaN/Infinity and preserves the second getter read without revalidation.
      typeof block.payloadSchemaVersion === 'number'
        ? block.payloadSchemaVersion
        : 0,
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Approved native number acceptance includes NaN/Infinity and preserves the second getter read without revalidation.
    order: typeof block.order === 'number' ? block.order : 0,
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Approved native number acceptance includes NaN/Infinity and preserves the second getter read without revalidation.
    version: typeof block.version === 'number' ? block.version : 0,
  }
}

function locationId(location: DocumentLocation): string {
  switch (location.kind) {
    case 'revision':
      return 'revision'
    case 'block':
      return location.blockId
    case 'sheet':
      return location.blockId
    case 'table':
      return location.tableId
    case 'change':
      return location.changeId
  }
}

function findMarked(root: HTMLElement | null, value: string) {
  if (!root) return undefined

  return Array.from(
    root.querySelectorAll<HTMLElement>('[data-doc-location]'),
  ).find((element) => element.dataset.docLocation === value)
}

function findComment(root: HTMLElement | null, commentId: string) {
  if (!root) return undefined

  return Array.from(
    root.querySelectorAll<HTMLElement>('[data-comment-id]'),
  ).find((element) => element.dataset.commentId === commentId)
}

// ---------------------------------------------------------------------------
// Change marks.
// ---------------------------------------------------------------------------

/** A changed block carries a bar in the gutter, and the bar jumps to its first change. */
function ChangeGutter({
  entry,
  onSelect,
}: {
  entry: DocumentBlockEntry
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      data-doc-gutter={entry.id}
      onClick={onSelect}
      aria-label={t('projects.documentReview.gutter', {
        count: entry.changes.length,
        label: entry.label,
      })}
      className="absolute inset-y-1 -left-3 w-[3px] rounded-full bg-review outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  )
}

/** Scalar before/after read as an insertion or a deletion in the prose. */
function InlineMark({ change }: { change: RevisionChange }) {
  return (
    <p className="mt-1.5 max-w-[680px] text-sm leading-6 text-fg-muted">
      <span className="mr-1.5 text-xs">
        {t('projects.documentReview.text')}
      </span>
      {change.before === undefined ? null : (
        <del
          className="text-danger-text"
          aria-label={t('projects.documentReview.removedText')}
        >
          {/* oxlint-disable-next-line typescript/no-base-to-string -- Approved native inline display: preserve the existing property read, String coercion and native exceptions, not JSON formatting. */}
          {String(change.before)}
        </del>
      )}
      {change.before !== undefined && change.after !== undefined ? ' ' : null}
      {change.after === undefined ? null : (
        <ins
          className="text-success-text no-underline"
          aria-label={t('projects.documentReview.insertedText')}
        >
          {/* oxlint-disable-next-line typescript/no-base-to-string -- Approved native inline display: preserve the existing property read, String coercion and native exceptions, not JSON formatting. */}
          {String(change.after)}
        </ins>
      )}
    </p>
  )
}

// ---------------------------------------------------------------------------
// Frozen block content.
// ---------------------------------------------------------------------------

function FrozenFacts({ block }: { block: CanonicalRevisionEntity }) {
  const payload: CanonicalRevisionEnvelope['record'] = isEntity(block.payload)
    ? block.payload
    : {}

  const facts = [
    [
      t('projects.documentReview.facts.name'),
      fieldValue(payload.displayName) ?? fieldValue(payload.label),
    ],
    [
      t('projects.documentReview.facts.mediaType'),
      fieldValue(payload.mediaType),
    ],
    [t('projects.documentReview.facts.size'), fieldValue(payload.byteSize)],
    [
      t('projects.documentReview.facts.protocol'),
      fieldValue(payload.protocolTitle),
    ],
    [
      t('projects.documentReview.facts.protocolId'),
      fieldValue(payload.protocolIdentifier),
    ],
    [
      t('projects.documentReview.facts.approval'),
      fieldValue(payload.approvalStatus),
    ],
    [t('projects.documentReview.facts.analysis'), fieldValue(payload.title)],
    [t('projects.documentReview.facts.run'), fieldValue(payload.runId)],
    [
      t('projects.documentReview.facts.datasetVersion'),
      fieldValue(payload.datasetVersionId),
    ],
  ].filter((entry): entry is [string, string] => entry[1] !== null)

  return (
    <div className="rounded-md border border-dashed bg-surface-muted px-3 py-2.5">
      <p className="text-xs font-semibold text-fg">
        {t('projects.documentReview.frozenAtSubmission', {
          type: text(block.type) ?? t('projects.documentReview.block'),
        })}
      </p>
      {facts.length > 0 ? (
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {facts.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt className="text-fg-muted">{label}</dt>
              <dd className="m-0 break-words">{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      ) : null}
      <p className="mt-1.5 text-xs text-fg-muted">
        {t('projects.documentReview.frozenNote')}
      </p>
    </div>
  )
}

function FrozenBlockContent({
  entry,
  recordId,
  onSheetCommentTarget,
  compact,
}: {
  entry: DocumentBlockEntry
  recordId: string
  onSheetCommentTarget?: (
    anchor: SheetCommentAnchor,
    suggest?: SuggestedEdit,
  ) => void
  compact: boolean
}) {
  if (entry.type === 'sheet') {
    return entry.evidence ? (
      <FrozenSheetEvidencePanel
        evidence={entry.evidence}
        onCommentTarget={onSheetCommentTarget}
        compact={compact}
      />
    ) : (
      <p
        role="status"
        className="rounded-md border border-dashed bg-surface-muted p-3 text-xs text-fg-muted"
      >
        {t('projects.documentReview.noSheetEvidence')}
      </p>
    )
  }

  const frozenAnalysis =
    entry.type === 'analysis' &&
    isEntity(entry.block.payload) &&
    isEntity(entry.block.payload.frozen)

  if (LIVE_PREVIEW_BLOCK_TYPES.has(entry.type) && !frozenAnalysis) {
    return <FrozenFacts block={entry.block} />
  }

  return <BlockPreview block={toPreviewBlock(entry.block, recordId)} frozen />
}

// ---------------------------------------------------------------------------
// Comments.
// ---------------------------------------------------------------------------

function CommentCard({
  anchor,
  revisionLabels,
  highlighted,
  note,
  onShowLocation,
  onOpenComment,
}: {
  anchor: DocumentCommentAnchor
  revisionLabels?: ReadonlyMap<string, string>
  highlighted: boolean
  /** Why the comment reads outside a marked part of the document. */
  note?: string
  onShowLocation?: (location: DocumentLocation) => void
  onOpenComment?: (commentId: string) => void
}) {
  const { comment, location, orphanReason } = anchor

  const anchoredLabel = comment.revision_id
    ? (revisionLabels?.get(comment.revision_id) ??
      t('projects.documentReview.revisionShort', {
        id: comment.revision_id.slice(0, 8),
      }))
    : null

  return (
    <aside
      data-comment-id={comment.id}
      id={`doc-comment-${comment.id}`}
      tabIndex={-1}
      aria-label={
        orphanReason
          ? t('projects.documentReview.orphanComment', {
              body: comment.body.slice(0, 60),
            })
          : t('projects.documentReview.comment', {
              body: comment.body.slice(0, 60),
            })
      }
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-md border border-warning/40 bg-surface px-3 py-2.5 text-sm shadow-overlay outline-none',
        highlighted && 'ring-2 ring-ring/40',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        {anchor.resolved ? (
          <span className="text-xs font-medium text-fg-muted">
            {t('projects.documentReview.resolved')}
          </span>
        ) : (
          <span className="text-xs font-medium text-fg">
            {t('projects.documentReview.open')}
          </span>
        )}
        {anchor.replies.length > 0 ? (
          <span className="text-xs text-fg-muted">
            {t('projects.documentReview.replies', {
              count: anchor.replies.length,
            })}
          </span>
        ) : null}
        {anchoredLabel ? (
          <span className="text-xs text-fg-muted">{anchoredLabel}</span>
        ) : null}
      </div>
      <p className="m-0 whitespace-pre-wrap break-words text-sm leading-6">
        <SuggestionBody body={comment.body} />
      </p>
      {orphanReason ? (
        <p className="m-0 text-xs text-fg-muted">
          {ORPHAN_REASON_TEXT[orphanReason]}
        </p>
      ) : null}
      {note ? <p className="m-0 text-xs text-fg-muted">{note}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {location && onShowLocation ? (
          <Button
            variant="quiet"
            size="sm"
            aria-label={t('projects.documentReview.showPlaceLabel', {
              id: comment.id,
            })}
            onClick={() => onShowLocation(location)}
          >
            {t('projects.documentReview.showLocation')}
          </Button>
        ) : null}
        {onOpenComment ? (
          <Button
            variant="quiet"
            size="sm"
            aria-label={t('projects.documentReview.openThreadLabel', {
              id: comment.id,
            })}
            onClick={() => onOpenComment(comment.id)}
          >
            {t('projects.documentReview.openInComments')}
          </Button>
        ) : null}
      </div>
    </aside>
  )
}

function CommentMarker({
  anchors,
  label,
  onShowComment,
}: {
  anchors: DocumentCommentAnchor[]
  label: string
  onShowComment: (commentId: string) => void
}) {
  if (anchors.length === 0) return null

  return (
    <Button
      variant="quiet"
      size="sm"
      aria-label={t('projects.documentReview.showComments', {
        count: anchors.length,
        label,
      })}
      onClick={() => onShowComment(anchors[0].comment.id)}
    >
      <Icon name="comment" size={12} aria-hidden="true" />
      {anchors.length}
    </Button>
  )
}

// ---------------------------------------------------------------------------
// Document.
// ---------------------------------------------------------------------------

function ChangeCards({
  changes,
  activeChangeId,
  onActiveChange,
  onCommentTarget,
  comparisonRevisionId,
  renderChangeAnchors,
}: {
  changes: RevisionChange[]
  activeChangeId: string | null
  onActiveChange: (changeId: string) => void
  onCommentTarget?: (target: DocumentAnchorTarget) => void
  comparisonRevisionId: string | null
  /** Anchored comments read beside the change they were written against. */
  renderChangeAnchors?: (changeId: string) => React.ReactNode
}) {
  return (
    <div className="mt-2 space-y-2">
      {changes.map((change) => (
        <div
          key={change.id}
          data-doc-location={change.id}
          tabIndex={-1}
          className="group/change outline-none"
          onFocus={() => onActiveChange(change.id)}
        >
          <ChangeCard change={change} active={change.id === activeChangeId} />
          {onCommentTarget ? (
            <Button
              variant="quiet"
              size="sm"
              className="mt-1 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/change:opacity-100 max-md:opacity-100"
              aria-label={t('projects.documentReview.commentOnChangeLabel', {
                label: change.label,
              })}
              onClick={() =>
                onCommentTarget({
                  targetKind: 'diff',
                  target: {
                    changeId: change.id,
                    area: change.area,
                    identity: change.identity,
                    comparisonRevisionId: comparisonRevisionId ?? undefined,
                  },
                })
              }
            >
              <Icon name="comment" size={12} aria-hidden="true" />
              {t('projects.documentReview.commentOnChange')}
            </Button>
          ) : null}
          {renderChangeAnchors ? renderChangeAnchors(change.id) : null}
        </div>
      ))}
    </div>
  )
}

const NO_COMMENTS: readonly CommentWire[] = []

/**
 * Selecting words in a block offers one small Comment button beside them, so
 * commenting starts where the reviewer is reading. The comment anchors to the
 * block the words are in.
 */
function SelectionCommentBar({
  rootRef,
  onCommentTarget,
}: {
  rootRef: React.RefObject<HTMLElement | null>
  onCommentTarget?: (target: DocumentAnchorTarget) => void
}) {
  const [bar, setBar] = React.useState<{
    top: number
    left: number
    blockId: string
    label: string
    quote: string
  } | null>(null)

  React.useEffect(() => {
    if (!onCommentTarget) return

    function update() {
      const root = rootRef.current
      const selection = window.getSelection()

      if (
        !root ||
        !selection ||
        selection.isCollapsed ||
        !selection.rangeCount
      ) {
        setBar(null)

        return
      }

      const range = selection.getRangeAt(0)
      const node = range.commonAncestorContainer
      const element = node instanceof Element ? node : node.parentElement
      const block = element?.closest<HTMLElement>('[data-doc-block]')

      if (!block || !root.contains(block) || !block.dataset.docBlock) {
        setBar(null)

        return
      }

      const rect = range.getBoundingClientRect()
      const base = root.getBoundingClientRect()

      setBar({
        top: rect.top - base.top - 40,
        left: Math.max(0, rect.left - base.left),
        blockId: block.dataset.docBlock,
        label: block.getAttribute('aria-label') ?? '',
        quote: selection.toString(),
      })
    }

    document.addEventListener('selectionchange', update)

    return () => document.removeEventListener('selectionchange', update)
  }, [onCommentTarget, rootRef])

  if (!bar || !onCommentTarget) return null

  return (
    <div
      role="toolbar"
      aria-label={t('projects.reviewRoom.selection.commentOn', {
        label: bar.label,
      })}
      style={{ top: bar.top, left: bar.left }}
      className="absolute z-20 flex items-center gap-1 rounded-lg border border-border bg-popover p-1 shadow-overlay"
    >
      <Button
        size="sm"
        variant="quiet"
        // Keeps the selection while the button is pressed.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          onCommentTarget({
            targetKind: 'block',
            target: { blockId: bar.blockId },
          })
          window.getSelection()?.removeAllRanges()
          setBar(null)
        }}
      >
        <Icon name="comment" size={12} aria-hidden="true" />
        {t('projects.reviewRoom.selection.comment')}
      </Button>
      <Button
        size="sm"
        variant="quiet"
        aria-label={t('projects.reviewRoom.suggestion.suggestOn', {
          label: bar.label,
        })}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          onCommentTarget({
            targetKind: 'block',
            target: { blockId: bar.blockId },
            suggest: { quote: bar.quote },
          })
          window.getSelection()?.removeAllRanges()
          setBar(null)
        }}
      >
        <Icon name="edit" size={12} aria-hidden="true" />
        {t('projects.reviewRoom.suggestion.suggest')}
      </Button>
    </div>
  )
}

export function RevisionDocumentReview({
  after,
  before = null,
  revisionId = null,
  comparisonRevisionId = null,
  comments = NO_COMMENTS,
  focusCommentId,
  onOpenComment,
  onCommentTarget,
  onSheetCommentTarget,
  revisionLabels,
  marks,
  commentsInMargin = false,
  renderBlockNote,
  className,
}: RevisionDocumentReviewProps) {
  const rootRef = React.useRef<HTMLElement>(null)
  const [ownMarks, setShowMarks] = React.useState(true)
  const showMarks = marks ?? ownMarks

  const [activeChangeId, setActiveChangeId] = React.useState<string | null>(
    null,
  )

  const [highlightedLocation, setHighlightedLocation] = React.useState<
    string | null
  >(null)

  const document: RevisionDocument = React.useMemo(
    () => buildRevisionDocument(before, after),
    [after, before],
  )

  const anchors = React.useMemo(
    () =>
      placeDocumentComments({
        document,
        comments,
        revisionId,
        comparisonRevisionId,
      }),
    [comments, comparisonRevisionId, document, revisionId],
  )

  const [highlightedComment, setHighlightedComment] = React.useState<
    string | null
  >(() =>
    focusCommentId &&
    anchors.some((anchor) => anchor.comment.id === focusCommentId)
      ? focusCommentId
      : null,
  )

  const [focusRequest, setFocusRequest] = React.useState({
    anchors,
    focusCommentId,
  })

  if (
    focusRequest.anchors !== anchors ||
    focusRequest.focusCommentId !== focusCommentId
  ) {
    setFocusRequest({ anchors, focusCommentId })

    if (
      focusCommentId &&
      anchors.some((anchor) => anchor.comment.id === focusCommentId)
    ) {
      setHighlightedComment(focusCommentId)
      setHighlightedLocation(null)
    }
  }

  const placed = anchors.filter(isPlaced)
  const orphans = anchors.filter((anchor) => anchor.orphanReason !== undefined)

  const anchorsFor = React.useCallback(
    (value: string) =>
      placed.filter((anchor) => locationId(anchor.location) === value),
    [placed],
  )

  /**
   * A comment can be anchored to a part of the frozen revision that carries no
   * change (an unchanged scientific table, for example). It is still placed —
   * its anchor holds — but the marked document has no section for it, so those
   * threads are listed rather than dropped.
   */
  const unmarked = React.useMemo(() => {
    const rendered = new Set<string>(['revision'])

    for (const block of document.blocks) rendered.add(block.id)

    for (const table of document.tables) rendered.add(table.tableId)

    for (const area of document.areas) rendered.add(`area-${area.key}`)

    for (const change of document.diff.changes) rendered.add(change.id)

    return placed.filter((anchor) => !rendered.has(locationId(anchor.location)))
  }, [document, placed])

  const orphanRegionRef = React.useRef<HTMLElement>(null)

  const showLocation = React.useCallback((location: DocumentLocation) => {
    const id = locationId(location)
    setHighlightedLocation(id)
    setHighlightedComment(null)
    // The element is already mounted: focus it so the move is announced.
    focusChange(findMarked(rootRef.current, id))
  }, [])

  const showComment = React.useCallback(
    (commentId: string) => {
      // The thread sits in the page's margin, outside this document: the page
      // opens it there.
      if (commentsInMargin && onOpenComment) {
        onOpenComment(commentId)

        // Asking again for the thread already open changes nothing on the
        // page, so bring focus to it here.
        window.document
          .querySelector<HTMLElement>(
            `[data-comment-id="${CSS.escape(commentId)}"]`,
          )
          ?.focus()

        return
      }

      setHighlightedComment(commentId)
      setHighlightedLocation(null)
      const element = findComment(rootRef.current, commentId)

      if (element) focusChange(element)
    },
    [commentsInMargin, onOpenComment],
  )

  React.useEffect(() => {
    if (!focusCommentId) return

    if (!anchors.some((anchor) => anchor.comment.id === focusCommentId)) return

    const element = findComment(rootRef.current, focusCommentId)

    if (element) focusChange(element)
  }, [anchors, focusCommentId])

  // oxlint-disable-next-line typescript/no-base-to-string -- Approved native frozen identity display: preserve String coercion/custom hooks and exceptions without narrowing the accepted identity.
  const recordId = String(document.revision.record.id ?? '')
  const totalChanges = document.diff.changes.length

  // SHELL-03.3: N and P step through the changed places while changes are
  // marked. Focusing a change's card makes it the active one and scrolls to it.
  const changeIds = React.useMemo(
    () => document.diff.changes.map((change) => change.id),
    [document],
  )

  const stepChange = React.useCallback(
    (delta: 1 | -1) => {
      const at = activeChangeId ? changeIds.indexOf(activeChangeId) : -1

      const target =
        at < 0
          ? delta > 0
            ? 0
            : changeIds.length - 1
          : Math.min(Math.max(at + delta, 0), changeIds.length - 1)

      const id = changeIds[target]

      if (!id) return

      rootRef.current
        ?.querySelector<HTMLElement>(`[data-doc-location="${CSS.escape(id)}"]`)
        ?.focus()
    },
    [activeChangeId, changeIds],
  )

  useRegisterShortcuts(
    React.useMemo(
      () =>
        showMarks && changeIds.length > 0
          ? reviewShortcuts({
              nextChange: () => stepChange(1),
              previousChange: () => stepChange(-1),
            })
          : [],
      [showMarks, changeIds.length, stepChange],
    ),
  )

  function renderAnchors(value: string, label: string) {
    const forLocation = anchorsFor(value)

    if (forLocation.length === 0 || commentsInMargin) return null

    return (
      <div
        role="group"
        aria-label={label}
        className="mt-3 flex min-w-0 flex-col gap-2 lg:max-w-[360px]"
      >
        {forLocation.map((anchor) => (
          <CommentCard
            key={anchor.comment.id}
            anchor={anchor}
            revisionLabels={revisionLabels}
            highlighted={highlightedComment === anchor.comment.id}
            onShowLocation={showLocation}
            onOpenComment={onOpenComment}
          />
        ))}
      </div>
    )
  }

  function renderChangeAnchors(changeId: string) {
    return renderAnchors(
      changeId,
      t('projects.documentReview.commentsOnChange'),
    )
  }

  const presentation = {
    document,
    rootRef,
    showMarks,
    setShowMarks,
    activeChangeId,
    setActiveChangeId,
    highlightedLocation,
    anchorsFor,
    showComment,
    recordId,
    totalChanges,
    renderAnchors,
    renderChangeAnchors,
    comparisonRevisionId,
    onCommentTarget,
    onSheetCommentTarget,
    commentsInMargin,
    renderBlockNote,
    marksControlled: marks !== undefined,
    onOpenComment,
  }

  return renderDocumentContents({
    presentation,
    className,
    renderUnplacedComments: () =>
      commentsInMargin
        ? null
        : renderUnplacedDocumentComments({
            unmarked,
            orphans,
            orphanRegionRef,
            revisionLabels,
            highlightedComment,
            showLocation,
            onOpenComment,
          }),
  })
}

function renderDocumentBlocks({
  presentation,
}: {
  presentation: {
    document: RevisionDocument
    rootRef: React.RefObject<HTMLElement | null>
    showMarks: boolean
    setShowMarks: React.Dispatch<React.SetStateAction<boolean>>
    activeChangeId: string | null
    setActiveChangeId: React.Dispatch<React.SetStateAction<string | null>>
    highlightedLocation: string | null
    anchorsFor: (value: string) => DocumentCommentAnchor[]
    showComment: (commentId: string) => void
    recordId: string
    totalChanges: number
    renderAnchors: (value: string, label: string) => React.ReactNode
    renderChangeAnchors: (changeId: string) => React.ReactNode
    comparisonRevisionId: string | null
    onCommentTarget?: RevisionDocumentReviewProps['onCommentTarget']
    onSheetCommentTarget?: RevisionDocumentReviewProps['onSheetCommentTarget']
    commentsInMargin: boolean
    renderBlockNote?: RevisionDocumentReviewProps['renderBlockNote']
    /** The page holds the marks switch, so the document draws none. */
    marksControlled: boolean
    onOpenComment?: RevisionDocumentReviewProps['onOpenComment']
  }
}) {
  const {
    document,
    rootRef,
    showMarks,
    activeChangeId,
    setActiveChangeId,
    highlightedLocation,
    anchorsFor,
    showComment,
    recordId,
    renderAnchors,
    renderChangeAnchors,
    comparisonRevisionId,
    onCommentTarget,
    onSheetCommentTarget,
    renderBlockNote,
    commentsInMargin,
  } = presentation

  function renderBlock(entry: DocumentBlockEntry) {
    const changed = entry.changes.length > 0
    const marked = showMarks && changed

    const content = (
      <FrozenBlockContent
        entry={entry}
        recordId={recordId}
        onSheetCommentTarget={onSheetCommentTarget}
        compact={commentsInMargin}
      />
    )

    const placedHere = anchorsFor(entry.id)

    return (
      <section
        key={entry.id}
        id={`doc-block-${entry.id}`}
        data-doc-location={entry.id}
        data-doc-block={entry.id}
        tabIndex={-1}
        aria-label={
          marked
            ? t('projects.documentReview.blockChanged', { label: entry.label })
            : entry.label
        }
        className={cn(
          'group/block relative flex min-w-0 flex-col rounded-md py-3 outline-none',
          highlightedLocation === entry.id && 'ring-2 ring-ring/40',
        )}
      >
        {marked ? (
          <ChangeGutter
            entry={entry}
            onSelect={() => {
              const first = entry.changes[0]
              setActiveChangeId(first.id)
              focusChange(findMarked(rootRef.current, first.id))
            }}
          />
        ) : null}
        {/* One quiet gutter button, there when the block is hovered or has
            focus, so the page carries no icon per block. */}
        <div className="absolute -left-10 top-3 flex flex-col items-center gap-1 max-lg:hidden">
          {onCommentTarget ? (
            <Button
              variant="quiet"
              size="sm"
              className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/block:opacity-100"
              aria-label={t('projects.documentReview.commentOn', {
                label: entry.label,
              })}
              onClick={() =>
                onCommentTarget({
                  targetKind: 'block',
                  target: { blockId: entry.id },
                })
              }
            >
              <Icon name="comment" size={12} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
        {marked || placedHere.length > 0 ? (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {marked ? (
                <span className="truncate text-xs text-fg-muted">
                  {entry.label}
                </span>
              ) : null}
              {marked ? (
                <KindBadge
                  kind={
                    entry.presence === 'added'
                      ? 'added'
                      : entry.presence === 'removed'
                        ? 'removed'
                        : entry.changes.every(
                              (change) => change.kind === 'moved',
                            )
                          ? 'moved'
                          : 'modified'
                  }
                />
              ) : null}
            </div>
            <CommentMarker
              anchors={placedHere}
              label={entry.label}
              onShowComment={showComment}
            />
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-start lg:gap-6">
          <div className="min-w-0 flex-1">
            {entry.presence === 'added' && marked ? (
              <ins className="block no-underline">{content}</ins>
            ) : entry.presence === 'removed' ? (
              <del className="block">{content}</del>
            ) : (
              content
            )}
            {marked
              ? entry.inline.map((change) => (
                  <InlineMark key={change.id} change={change} />
                ))
              : null}
            {renderBlockNote ? renderBlockNote(entry.id) : null}
            {marked ? (
              <ChangeCards
                changes={entry.changes}
                activeChangeId={activeChangeId}
                onActiveChange={setActiveChangeId}
                onCommentTarget={onCommentTarget}
                comparisonRevisionId={comparisonRevisionId}
                renderChangeAnchors={renderChangeAnchors}
              />
            ) : null}
          </div>
          {renderAnchors(
            entry.id,
            t('projects.documentReview.commentsOn', { label: entry.label }),
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="flex min-w-0 flex-col">
      {document.blocks.map(renderBlock)}
    </div>
  )
}

function renderDocumentContents({
  presentation,
  className,
  renderUnplacedComments,
}: Pick<RevisionDocumentReviewProps, 'className'> & {
  presentation: Parameters<typeof renderDocumentBlocks>[0]['presentation']
  renderUnplacedComments: () => React.ReactNode
}) {
  const {
    document,
    rootRef,
    showMarks,
    setShowMarks,
    activeChangeId,
    setActiveChangeId,
    highlightedLocation,
    anchorsFor,
    showComment,
    totalChanges,
    renderAnchors,
    renderChangeAnchors,
    comparisonRevisionId,
    onCommentTarget,
    marksControlled,
  } = presentation

  return (
    <section
      ref={rootRef}
      aria-label={t('projects.documentReview.label')}
      className={cn('relative min-w-0 space-y-2', className)}
    >
      <header
        id="revision-document-header"
        data-doc-location="revision"
        tabIndex={-1}
        className={cn(
          'outline-none',
          highlightedLocation === 'revision' && 'ring-2 ring-ring/40',
        )}
      >
        {marksControlled ? null : document.comparison ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <span className="text-xs text-fg-muted" aria-live="polite">
              {t('projects.documentReview.changes', { count: totalChanges })} ·{' '}
              {t('projects.documentReview.blocksMarked', {
                count: document.changedBlockCount,
              })}
            </span>
            <Button
              variant="secondary"
              size="sm"
              aria-pressed={showMarks}
              aria-label={
                showMarks
                  ? t('projects.documentReview.hideMarksLabel')
                  : t('projects.documentReview.showMarksLabel')
              }
              onClick={() => setShowMarks((current) => !current)}
            >
              {showMarks
                ? t('projects.documentReview.hideMarks')
                : t('projects.documentReview.showMarks')}
            </Button>
          </div>
        ) : null}
        {renderAnchors(
          'revision',
          t('projects.documentReview.commentsOnWhole'),
        )}
      </header>

      <SelectionCommentBar
        rootRef={rootRef}
        onCommentTarget={onCommentTarget}
      />

      {document.unchanged && document.comparison ? (
        <div role="status" className="text-sm">
          <p className="font-semibold">
            {t('projects.documentReview.unchanged.title')}
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            {t('projects.documentReview.unchanged.body')}
          </p>
        </div>
      ) : null}

      {renderDocumentBlocks({ presentation })}

      {document.tables.map((table) => (
        <section
          key={table.tableId}
          id={`doc-table-${table.tableId}`}
          data-doc-location={table.tableId}
          tabIndex={-1}
          aria-label={t('projects.documentReview.tableLabel', {
            label: table.label,
          })}
          className={cn(
            'relative min-w-0 rounded-md border border-border-subtle px-4 py-3 outline-none',
            highlightedLocation === table.tableId && 'ring-2 ring-ring/40',
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-fg-muted">
              {t('projects.documentReview.tableHeading', {
                label: table.label,
              })}
            </span>
            <div className="flex items-center gap-2">
              <KindBadge kind="modified" />
              {showMarks ? (
                <CommentMarker
                  anchors={anchorsFor(table.tableId)}
                  label={table.label}
                  onShowComment={showComment}
                />
              ) : null}
            </div>
          </div>
          {showMarks ? (
            <ChangeCards
              changes={table.changes}
              activeChangeId={activeChangeId}
              onActiveChange={setActiveChangeId}
              onCommentTarget={onCommentTarget}
              comparisonRevisionId={comparisonRevisionId}
              renderChangeAnchors={renderChangeAnchors}
            />
          ) : (
            <p className="mt-2 text-xs text-fg-muted">
              {t('projects.documentReview.hidden', {
                count: table.changes.length,
              })}
            </p>
          )}
          {renderAnchors(
            table.tableId,
            t('projects.documentReview.commentsOn', { label: table.label }),
          )}
        </section>
      ))}

      {document.areas.map((area) => (
        <section
          key={area.key}
          id={`doc-area-${area.key}`}
          data-doc-location={`area-${area.key}`}
          tabIndex={-1}
          aria-label={area.label}
          className="min-w-0 rounded-md border border-border-subtle px-4 py-3 outline-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-fg-muted">{area.label}</span>
            <KindBadge kind="modified" />
          </div>
          {showMarks ? (
            <ChangeCards
              changes={area.changes}
              activeChangeId={activeChangeId}
              onActiveChange={setActiveChangeId}
              onCommentTarget={onCommentTarget}
              comparisonRevisionId={comparisonRevisionId}
              renderChangeAnchors={renderChangeAnchors}
            />
          ) : (
            <p className="mt-2 text-xs text-fg-muted">
              {t('projects.documentReview.hidden', {
                count: area.changes.length,
              })}
            </p>
          )}
          {renderAnchors(
            `area-${area.key}`,
            t('projects.documentReview.commentsOn', { label: area.label }),
          )}
        </section>
      ))}

      {document.unattributed.length > 0 ? (
        <section
          aria-label={t('projects.documentReview.unplaced')}
          className="min-w-0 rounded-lg border border-dashed px-6 py-4 md:px-10"
        >
          <p className="text-xs text-fg-muted">
            {t('projects.documentReview.otherChanges')}
          </p>
          <ChangeCards
            changes={document.unattributed}
            activeChangeId={activeChangeId}
            onActiveChange={setActiveChangeId}
            onCommentTarget={onCommentTarget}
            comparisonRevisionId={comparisonRevisionId}
            renderChangeAnchors={renderChangeAnchors}
          />
        </section>
      ) : null}

      {renderUnplacedComments()}
    </section>
  )
}

function renderUnplacedDocumentComments({
  unmarked,
  orphans,
  orphanRegionRef,
  revisionLabels,
  highlightedComment,
  showLocation,
  onOpenComment,
}: Pick<RevisionDocumentReviewProps, 'revisionLabels' | 'onOpenComment'> & {
  unmarked: DocumentCommentAnchor[]
  orphans: DocumentCommentAnchor[]
  orphanRegionRef: React.RefObject<HTMLElement | null>
  highlightedComment: string | null
  showLocation: (location: DocumentLocation) => void
}) {
  return (
    <>
      {unmarked.length > 0 ? (
        <section
          aria-label={t('projects.documentReview.unmarked.title')}
          className="min-w-0 rounded-lg border border-dashed px-4 py-3"
        >
          <h2 className="text-sm font-semibold">
            {t('projects.documentReview.unmarked.title')}
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            {t('projects.documentReview.unmarked.body')}
          </p>
          <div className="mt-3 flex min-w-0 flex-col gap-2">
            {unmarked.map((anchor) => (
              <CommentCard
                key={anchor.comment.id}
                anchor={anchor}
                revisionLabels={revisionLabels}
                highlighted={highlightedComment === anchor.comment.id}
                onShowLocation={showLocation}
                onOpenComment={onOpenComment}
              />
            ))}
          </div>
        </section>
      ) : null}

      {orphans.length > 0 ? (
        <section
          ref={orphanRegionRef}
          tabIndex={-1}
          aria-label={t('projects.documentReview.orphans.title')}
          className="min-w-0 rounded-lg border border-dashed bg-surface-muted px-4 py-3 outline-none"
        >
          <h2 className="text-sm font-semibold">
            {t('projects.documentReview.orphans.title')}
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            {t('projects.documentReview.orphans.body')}
          </p>
          <div className="mt-3 flex min-w-0 flex-col gap-2">
            {orphans.map((anchor) => (
              <CommentCard
                key={anchor.comment.id}
                anchor={anchor}
                revisionLabels={revisionLabels}
                highlighted={highlightedComment === anchor.comment.id}
                onOpenComment={onOpenComment}
              />
            ))}
          </div>
        </section>
      ) : null}
    </>
  )
}
