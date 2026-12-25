import { blockTypeLabel } from '#/components/notebook/block-labels'
import * as React from 'react'
import { z } from 'zod'

import { BlockPreview } from '#/components/notebook/block-preview'
import { FrozenSheetAnalysis } from './frozen-sheet-analysis'
import { RecordedAnalysesContext } from '#/lib/recorded-analysis-context'
import type { RecordedAnalyses } from '#/lib/recorded-analysis-context'
import type { FrozenSheetEvidence } from '#/lib/sheet-evidence'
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
import { DescriptionList } from '#/components/ui/layout'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

export interface DocumentAnchorTarget {
  targetKind: CommentTargetKind
  target: CommentTarget

  suggest?: SuggestedEdit
}

export interface RevisionDocumentReviewProps {
  after: CanonicalRevisionEnvelope

  before?: CanonicalRevisionEnvelope | null

  revisionId?: string | null

  comparisonRevisionId?: string | null

  comments?: readonly CommentWire[]

  focusCommentId?: string

  onOpenComment?: (commentId: string) => void

  onCommentTarget?: (target: DocumentAnchorTarget) => void

  onSheetCommentTarget?: (
    anchor: SheetCommentAnchor,
    suggest?: SuggestedEdit,
  ) => void

  revisionLabels?: ReadonlyMap<string, string>

  marks?: boolean

  commentsInMargin?: boolean

  renderBlockNote?: (blockId: string) => React.ReactNode
  className?: string
}

const LIVE_PREVIEW_BLOCK_TYPES = new Set([
  'sheet',
  'file',
  'protocol_reference',
  'pipeline_output',
  'analysis',
  'plate_run',
])

function isEntity(value: unknown): value is CanonicalRevisionEntity {
  return (
    value instanceof Object &&
    !(value instanceof Function) &&
    !(value instanceof Array)
  )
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

function sentenceCase(value: string | null): string | null {
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : null
}

const nativeNumber = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
])

function nativeNumberValue<Value>(read: () => Value) {
  return nativeNumber.safeParse(read()).success
    ? nativeNumber.parse(read())
    : undefined
}

function nativeStringValue<Value>(read: () => Value) {
  return z.string().safeParse(read()).success
    ? z.string().parse(read())
    : undefined
}

function toPreviewBlock(
  block: CanonicalRevisionEntity,
  recordId: string,
): NotebookBlock {
  const payload = isEntity(block.payload) ? block.payload : {}

  return {
    id: String(block.id),
    recordId,

    type: nativeStringValue(() => block.type) ?? 'unknown',
    payload,
    payloadSchemaVersion:
      nativeNumberValue(() => block.payloadSchemaVersion) ?? 0,

    order: nativeNumberValue(() => block.order) ?? 0,

    version: nativeNumberValue(() => block.version) ?? 0,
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

function displayText<Value>(value: Value): string {
  return String(value)
}

function InlineMark({ change }: { change: RevisionChange }) {
  return (
    <p className="mt-1.5 text-prose leading-6 text-fg-muted">
      <span className="mr-1.5 text-caption">
        {t('projects.documentReview.text')}
      </span>
      {change.before === undefined ? null : (
        <del
          className="text-danger-text"
          aria-label={t('projects.documentReview.removedText')}
        >
          {displayText(change.before)}
        </del>
      )}
      {change.before !== undefined && change.after !== undefined ? ' ' : null}
      {change.after === undefined ? null : (
        <ins
          className="text-success-text no-underline"
          aria-label={t('projects.documentReview.insertedText')}
        >
          {displayText(change.after)}
        </ins>
      )}
    </p>
  )
}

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
      sentenceCase(fieldValue(payload.approvalStatus)),
    ],
    [t('projects.documentReview.facts.analysis'), fieldValue(payload.title)],
    [t('projects.documentReview.facts.run'), fieldValue(payload.runId)],
    [
      t('projects.documentReview.facts.datasetVersion'),
      fieldValue(payload.datasetVersionId),
    ],
  ].filter((entry): entry is [string, string] => entry[1] !== null)

  return (
    <Card padding="none" tone="muted" className="border-dashed px-3 py-2.5">
      <p className="text-caption font-semibold text-fg">
        {t('projects.documentReview.frozenAtSubmission', {
          type:
            blockTypeLabel(text(block.type) ?? '') ||
            t('projects.documentReview.block'),
        })}
      </p>
      {facts.length > 0 ? (
        <DescriptionList
          className="mt-1.5 gap-y-0.5 text-caption"
          items={facts}
        />
      ) : null}
      <p className="mt-1.5 text-caption text-fg-muted">
        {t('projects.documentReview.frozenNote')}
      </p>
    </Card>
  )
}

function FrozenBlockContent({
  entry,
  sheetEvidence,
  recorded,
  recordId,
  onSheetCommentTarget,
  compact,
}: {
  entry: DocumentBlockEntry
  sheetEvidence: readonly FrozenSheetEvidence[]
  recorded: RecordedAnalyses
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
      <Card
        render={<p />}
        tone="muted"
        role="status"
        className="border-dashed text-caption text-fg-muted"
      >
        {t('projects.documentReview.noSheetEvidence')}
      </Card>
    )
  }

  const frozenAnalysis =
    entry.type === 'analysis' &&
    isEntity(entry.block.payload) &&
    isEntity(entry.block.payload.frozen)

  if (
    entry.type === 'analysis' &&
    !frozenAnalysis &&
    isEntity(entry.block.payload)
  ) {
    const sheetFit = (
      <FrozenSheetAnalysis
        settings={entry.block.payload.definitionSnapshot}
        evidence={sheetEvidence}
        recorded={recorded.results.get(entry.id)}
        recordingFailed={recorded.failed}
      />
    )

    return (
      <>
        <FrozenFacts block={entry.block} />
        {sheetFit}
      </>
    )
  }

  if (LIVE_PREVIEW_BLOCK_TYPES.has(entry.type) && !frozenAnalysis) {
    return <FrozenFacts block={entry.block} />
  }

  return (
    <RecordedAnalysesContext.Provider value={recorded}>
      <BlockPreview block={toPreviewBlock(entry.block, recordId)} frozen />
    </RecordedAnalysesContext.Provider>
  )
}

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
    <Card
      render={<aside />}
      padding="none"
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
        'flex min-w-0 flex-col gap-2 border-warning/40 px-3 py-2.5 text-prose shadow-overlay outline-none',
        highlighted && 'ring-2 ring-ring/40',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        {anchor.resolved ? (
          <span className="text-caption font-medium text-fg-muted">
            {t('projects.documentReview.resolved')}
          </span>
        ) : (
          <span className="text-caption font-medium text-fg">
            {t('projects.documentReview.open')}
          </span>
        )}
        {anchor.replies.length > 0 ? (
          <span className="text-caption text-fg-muted">
            {t('projects.documentReview.replies', {
              count: anchor.replies.length,
            })}
          </span>
        ) : null}
        {anchoredLabel ? (
          <span className="text-caption text-fg-muted">{anchoredLabel}</span>
        ) : null}
      </div>
      <p className="m-0 whitespace-pre-wrap break-words text-prose leading-6">
        <SuggestionBody body={comment.body} />
      </p>
      {orphanReason ? (
        <p className="m-0 text-caption text-fg-muted">
          {ORPHAN_REASON_TEXT[orphanReason]}
        </p>
      ) : null}
      {note ? <p className="m-0 text-caption text-fg-muted">{note}</p> : null}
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
    </Card>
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
    <Card
      padding="none"
      role="toolbar"
      aria-label={t('projects.reviewRoom.selection.commentOn', {
        label: bar.label,
      })}
      style={{ top: bar.top, left: bar.left }}
      className="absolute z-20 flex items-center gap-1 bg-popover p-1 shadow-overlay"
    >
      <Button
        size="sm"
        variant="quiet"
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
    </Card>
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

    focusChange(findMarked(rootRef.current, id))
  }, [])

  const showComment = React.useCallback(
    (commentId: string) => {
      if (commentsInMargin && onOpenComment) {
        onOpenComment(commentId)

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

  const recordId = z.coerce.string().parse(document.revision.record.id ?? '')
  const totalChanges = document.diff.changes.length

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
        sheetEvidence={document.revision.sheetEvidence ?? []}
        recorded={{
          results: new Map(
            (document.revision.analysisResults ?? []).map((row) => [
              row.block_id,
              row,
            ]),
          ),
          failed: document.revision.analysisRecordingFailed === true,
        }}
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
                <span className="truncate text-caption text-fg-muted">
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
            <span className="text-caption text-fg-muted" aria-live="polite">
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
        <div role="status" className="text-prose">
          <p className="font-semibold">
            {t('projects.documentReview.unchanged.title')}
          </p>
          <p className="mt-1 text-caption text-fg-muted">
            {t('projects.documentReview.unchanged.body')}
          </p>
        </div>
      ) : null}

      {renderDocumentBlocks({ presentation })}

      {document.tables.map((table) => (
        <Card
          render={<section />}
          tone="plain"
          padding="none"
          key={table.tableId}
          id={`doc-table-${table.tableId}`}
          data-doc-location={table.tableId}
          tabIndex={-1}
          aria-label={t('projects.documentReview.tableLabel', {
            label: table.label,
          })}
          className={cn(
            'relative border-border-subtle px-4 py-3 outline-none',
            highlightedLocation === table.tableId && 'ring-2 ring-ring/40',
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption text-fg-muted">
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
            <p className="mt-2 text-caption text-fg-muted">
              {t('projects.documentReview.hidden', {
                count: table.changes.length,
              })}
            </p>
          )}
          {renderAnchors(
            table.tableId,
            t('projects.documentReview.commentsOn', { label: table.label }),
          )}
        </Card>
      ))}

      {document.areas.map((area) => (
        <Card
          render={<section />}
          tone="plain"
          padding="none"
          key={area.key}
          id={`doc-area-${area.key}`}
          data-doc-location={`area-${area.key}`}
          tabIndex={-1}
          aria-label={area.label}
          className="border-border-subtle px-4 py-3 outline-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption text-fg-muted">{area.label}</span>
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
            <p className="mt-2 text-caption text-fg-muted">
              {t('projects.documentReview.hidden', {
                count: area.changes.length,
              })}
            </p>
          )}
          {renderAnchors(
            `area-${area.key}`,
            t('projects.documentReview.commentsOn', { label: area.label }),
          )}
        </Card>
      ))}

      {document.unattributed.length > 0 ? (
        <Card
          render={<section />}
          tone="plain"
          padding="none"
          aria-label={t('projects.documentReview.unplaced')}
          className="border-dashed px-6 py-4 md:px-10"
        >
          <p className="text-caption text-fg-muted">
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
        </Card>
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
        <Card
          render={<section />}
          tone="plain"
          padding="none"
          aria-label={t('projects.documentReview.unmarked.title')}
          className="border-dashed px-4 py-3"
        >
          <SectionHeading level="group">
            {t('projects.documentReview.unmarked.title')}
          </SectionHeading>
          <p className="mt-1 text-caption text-fg-muted">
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
        </Card>
      ) : null}

      {orphans.length > 0 ? (
        <Card
          render={<section ref={orphanRegionRef} />}
          tone="muted"
          padding="none"

          tabIndex={-1}
          aria-label={t('projects.documentReview.orphans.title')}
          className="border-dashed px-4 py-3 outline-none"
        >
          <SectionHeading level="group">
            {t('projects.documentReview.orphans.title')}
          </SectionHeading>
          <p className="mt-1 text-caption text-fg-muted">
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
        </Card>
      ) : null}
    </>
  )
}
