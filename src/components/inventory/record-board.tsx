import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type {
  CollisionDetection,
  DragEndEvent,
  DragStartEvent,
} from '@dnd-kit/core'

import { Icon } from '#/components/icons'
import { MoveReasonDialog } from '#/components/record-page/move-reason-dialog'
import { Avatar } from '#/components/ui/avatar'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { ListLoadError } from '#/components/ui/list-load-error'
import { ObjectLink } from '#/components/ui/object-link'
import { Skeleton } from '#/components/ui/skeleton'
import { Dot } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { useOpenRow } from '#/components/workspace/workspace-navigation'
import { t } from '#/copy'
import { listFailed } from '#/lib/list-failed'
import { objectPath } from '#/lib/navigation'
import { notebookDataClient, recordKindLabel } from '#/lib/notebook-data'
import {
  boardGroups,
  isExperimentStart,
  moveBlock,
  moveNeedsReason,
  moveRecordNow,
} from '#/lib/record-board'
import type { BoardColumn, BoardGroup, MoveBlock } from '#/lib/record-board'
import type { RecordWorkflow } from '#/lib/record-workflows'
import {
  fetchRecordWorkflow,
  kindHasWorkflow,
  recordWorkflowKeys,
} from '#/lib/record-workflows'
import { statusWord } from '#/lib/status-words'
import { useWorkflowWordsVersion } from '#/lib/use-workflow-words'
import { cn } from '#/lib/utils'
import { invalidateRecordChange } from '#/lib/query-invalidation'
import { requestKeys } from '#/lib/requests'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { CATEGORY_TONES, workflowStatusTone } from '#/lib/status-tone'

export interface BoardCard {
  id: string

  ref: string
  title: string

  status: string

  detail?: string | null

  person?: { id?: string | null; name: string } | null

  locked?: boolean

  still?: boolean
}

export interface BoardMoves {
  block: (
    card: BoardCard,
    from: string,
    column: BoardColumn,
  ) => MoveBlock | null

  asksWhy: (card: BoardCard, from: string, column: BoardColumn) => boolean
  move: (
    card: BoardCard,
    column: BoardColumn,
    why: string | null,
  ) => Promise<void>
}

const COLUMN_CAP = 30

const CATEGORY_WORDS = {
  not_started: 'features.recordWorkflows.menu.category.not_started',
  active: 'features.recordWorkflows.menu.category.active',
  in_review: 'features.recordWorkflows.menu.category.in_review',
  done: 'features.recordWorkflows.menu.category.done',
  cancelled: 'features.recordWorkflows.menu.category.cancelled',
} as const

const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args)

  return within.length > 0 ? within : rectIntersection(args)
}

interface Guard {
  cardId: string
  columnKey: string
  block: MoveBlock
}

interface Asking {
  card: BoardCard
  column: BoardColumn
}

interface BoardProps {
  kind: string
  cards: readonly BoardCard[]

  canWrite: boolean

  onSendForReview?: (card: BoardCard) => void

  moves?: BoardMoves

  label?: string
}

export function RecordBoard({
  isLoading = false,
  ...props
}: BoardProps & {
  isLoading?: boolean
}) {
  useWorkflowWordsVersion()
  const { kind } = props

  const workflow = useQuery({
    queryKey: recordWorkflowKeys.kind(kind),
    queryFn: () => fetchRecordWorkflow(notebookDataClient, kind),
    enabled: kindHasWorkflow(kind),
    staleTime: 60_000,
  })

  if (!kindHasWorkflow(kind))
    return (
      <p className="px-6 py-8 text-body text-fg-muted">
        {t('features.recordBoard.board.noWorkflow')}
      </p>
    )

  if (listFailed(workflow))
    return (
      <ListLoadError
        list={t('features.recordBoard.board.loadFailed')}
        onRetry={() => void workflow.refetch()}
        retrying={workflow.isFetching}
      />
    )

  if (!workflow.data || isLoading) return <BoardSkeleton />

  return <LoadedBoard flow={workflow.data} {...props} />
}

interface Move {
  to: string
  /** The statuses the list may still show from before the move. */
  from: readonly string[]
  saving: boolean
}

const isWaiting = (move: Move | undefined, card: BoardCard): move is Move =>
  move !== undefined && (move.saving || move.from.includes(card.status))

function useBoardMoves({
  flow,
  kind,
  cards,
  canWrite,
  own,
}: {
  flow: RecordWorkflow
  kind: string
  cards: readonly BoardCard[]
  canWrite: boolean
  own?: BoardMoves
}) {
  const queryClient = useQueryClient()
  const [moved, setMoved] = useState<ReadonlyMap<string, Move>>(new Map())
  const [guard, setGuard] = useState<Guard | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)

  const statusOf = (card: BoardCard) => {
    const move = moved.get(card.id)

    return isWaiting(move, card) ? move.to : card.status
  }

  // A refresh can be cut short by the next one, so a move is over only once
  // the list itself shows it. Ending it sooner puts the card back for a moment.
  const landed = cards.filter(
    (card) => moved.has(card.id) && !isWaiting(moved.get(card.id), card),
  )

  if (landed.length)
    setMoved((prev) => {
      const next = new Map(prev)

      for (const card of landed) next.delete(card.id)

      return next
    })

  async function run(card: BoardCard, column: BoardColumn, why: string | null) {
    const start =
      !own && isExperimentStart(flow, kind, statusOf(card), column.status.key)

    const from = flow.statuses.find((s) => s.key === statusOf(card))

    setGuard(null)
    setMoved((prev) => {
      const earlier = prev.get(card.id)

      const before = [
        card.status,
        ...(earlier ? [earlier.to, ...earlier.from] : []),
      ].filter((key) => key !== column.status.key)

      return new Map(prev).set(card.id, {
        to: column.status.key,
        from: before,
        saving: true,
      })
    })

    const endMove = (saved: boolean) =>
      setMoved((prev) => {
        const move = prev.get(card.id)

        if (move?.to !== column.status.key) return prev

        const next = new Map(prev)

        if (saved) next.set(card.id, { ...move, saving: false })
        else next.delete(card.id)

        return next
      })

    try {
      if (own) await own.move(card, column, why)
      else
        await moveRecordNow(notebookDataClient, {
          recordId: card.id,
          status: column.status.key,
          reason: why,
          start,
        })
      toast(
        t(
          start ? 'features.recordBoard.started' : 'features.recordBoard.moved',
          { ref: card.ref, status: column.status.label },
        ),
        // A plain move can be taken back; a decision on a request, or the
        // start of an experiment, can't.
        from && !own && !start
          ? {
              action: {
                label: t('common.actions.undo'),
                onClick: () =>
                  void run(
                    { ...card, status: column.status.key },
                    { status: from, inWorkflow: true },
                    // Moving back often needs a reason; Undo gives its own.
                    t('features.recordBoard.undoReason', {
                      status: column.status.label,
                    }),
                  ),
              },
            }
          : undefined,
      )
      setAsking(null)
      await invalidateRecordChange(queryClient, {
        recordId: card.id,
        kind,
      })

      if (own)
        await queryClient.invalidateQueries({ queryKey: requestKeys.all })

      endMove(true)
    } catch (error) {
      endMove(false)
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t('features.recordWorkflows.menu.moveFailed'),
      )
    }
  }

  function attempt(card: BoardCard, column: BoardColumn) {
    const current = statusOf(card)

    if (!canWrite || card.locked || current === column.status.key) return

    const block = own
      ? own.block(card, current, column)
      : moveBlock(flow, kind, current, column)

    const asks = own
      ? own.asksWhy(card, current, column)
      : moveNeedsReason(flow, kind, current, column.status)

    if (block)
      setGuard({ cardId: card.id, columnKey: column.status.key, block })
    else if (asks) setAsking({ card, column })
    else void run(card, column, null)
  }

  return {
    isSaving: (card: BoardCard) => moved.get(card.id)?.saving ?? false,
    guard,
    dismissGuard: () => setGuard(null),
    asking,
    cancelAsking: () => setAsking(null),
    busy: [...moved.values()].some((move) => move.saving),
    statusOf,
    run,
    attempt,
  }
}

export function FlowBoard(props: BoardProps & { flow: RecordWorkflow }) {
  useWorkflowWordsVersion()

  return <LoadedBoard {...props} />
}

function LoadedBoard({
  flow,
  kind,
  cards,
  canWrite,
  onSendForReview,
  moves: own,
  label,
}: BoardProps & { flow: RecordWorkflow }) {
  const router = useNavigate()
  const moves = useBoardMoves({ flow, kind, cards, canWrite, own })
  const { statusOf, isSaving, guard, asking } = moves
  const [dragging, setDragging] = useState<BoardCard | null>(null)

  const open = useOpenRow<BoardCard>(
    (options) => void router(options),
    (card) => objectPath(kind, card.id) ?? objectPath('record', card.id),
    (card) => card.title,
  )

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor),
  )

  const linkKind = objectPath(kind, 'x') ? kind : 'record'

  const groups = boardGroups(flow, kind, cards.map(statusOf))

  function onDragStart(event: DragStartEvent) {
    moves.dismissGuard()
    setDragging(cards.find((card) => card.id === event.active.id) ?? null)
  }

  function onDragEnd(event: DragEndEvent) {
    setDragging(null)

    const card = cards.find((c) => c.id === event.active.id)
    const columnKey = String(event.over?.id ?? '').replace(/^column:/, '')

    const column = groups
      .flatMap((g) => g.columns)
      .find((c) => c.status.key === columnKey)

    if (card && column) moves.attempt(card, column)
  }

  const cardsIn = (key: string) =>
    cards.filter((card) => statusOf(card) === key)

  return (
    <div
      role="region"
      aria-label={t('features.recordBoard.board.label', {
        kind: label ?? recordKindLabel(kind),
      })}
      data-testid="record-board"
      className="overflow-x-auto px-4 py-3 md:px-6"
    >
      {flow.canManage ? (
        <div className="sticky left-0 mb-2 flex justify-end">
          <Button
            size="sm"
            variant="quiet"
            icon="settings"
            onClick={() =>
              void router({
                href: `/settings/lab/record-workflows?kind=${encodeURIComponent(kind)}`,
              })
            }
          >
            {t('features.recordBoard.board.editWorkflow')}
          </Button>
        </div>
      ) : null}
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className="flex w-max min-w-full items-start gap-4">
          {groups.map((group) => (
            <CategoryGroup key={group.category} group={group}>
              {group.columns.map((column) => (
                <BoardColumnView
                  key={column.status.key}
                  column={column}
                  cards={cardsIn(column.status.key)}
                  kind={kind}
                  canWrite={canWrite}
                  guard={guard?.columnKey === column.status.key ? guard : null}
                  card={(c) => (
                    <BoardCardView
                      key={c.id}
                      card={c}
                      linkKind={linkKind}
                      groups={groups}
                      currentStatus={statusOf(c)}
                      canMove={canWrite && !c.locked && !c.still}
                      pending={isSaving(c)}
                      onOpen={open}
                      onMove={(target) => moves.attempt(c, target)}
                    />
                  )}
                  cardFor={(id) => cards.find((c) => c.id === id)}
                  onDismissGuard={moves.dismissGuard}
                  onSendForReview={onSendForReview}
                  sourceStatus={(id) => {
                    const found = cards.find((c) => c.id === id)

                    return found ? statusOf(found) : ''
                  }}
                />
              ))}
            </CategoryGroup>
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging ? (
            <div className="w-[236px] rotate-[-2deg] cursor-grabbing rounded-md shadow-overlay">
              <CardFace card={dragging} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <MoveReasonDialog
        statusLabel={asking?.column.status.label ?? null}
        busy={moves.busy}
        onCancel={moves.cancelAsking}
        onConfirm={(why) =>
          asking && void moves.run(asking.card, asking.column, why)
        }
      />
    </div>
  )
}

function CategoryGroup({
  group,
  children,
}: {
  group: BoardGroup
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={t(CATEGORY_WORDS[group.category])}
      className="flex flex-col gap-1.5"
      // A group takes spare width in step with its columns, so the board
      // fills the pane; a column never grows past a card that still reads well.
      style={{ flexGrow: group.columns.length }}
    >
      <div className="flex h-[22px] items-center gap-1.5 border-b border-border-subtle px-1 text-label text-fg-muted">
        <Dot tone={CATEGORY_TONES[group.category]} />
        {t(CATEGORY_WORDS[group.category])}
      </div>
      <div className="flex items-start gap-2 [&>section]:max-w-[360px] [&>section]:grow">
        {children}
      </div>
    </section>
  )
}

function BoardColumnView({
  column,
  cards,
  kind,
  canWrite,
  guard,
  card,
  cardFor,
  onDismissGuard,
  onSendForReview,
  sourceStatus,
}: {
  column: BoardColumn
  cards: readonly BoardCard[]
  kind: string
  canWrite: boolean
  guard: Guard | null
  card: (card: BoardCard) => React.ReactNode
  cardFor: (id: string) => BoardCard | undefined
  onDismissGuard: () => void
  onSendForReview?: (card: BoardCard) => void
  sourceStatus: (id: string) => string
}) {
  const { status } = column

  const { setNodeRef, isOver } = useDroppable({
    id: `column:${status.key}`,
    disabled: !canWrite,
  })

  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? cards : cards.slice(0, COLUMN_CAP)
  const guarded = guard ? cardFor(guard.cardId) : undefined

  return (
    <section
      ref={setNodeRef}
      aria-label={t('features.recordBoard.board.columnLabel', {
        status: status.label,
        count: cards.length,
      })}
      data-status={status.key}
      className={cn(
        'flex w-[248px] shrink-0 flex-col gap-1.5 rounded-lg bg-surface-muted p-1.5 transition-colors',
        isOver &&
          !guard &&
          'bg-surface-hover shadow-[inset_0_0_0_1.5px_var(--border-strong)]',
        guard &&
          'bg-warning-wash shadow-[inset_0_0_0_1.5px_var(--warning-border)]',
      )}
    >
      <div className="flex h-[26px] items-center gap-1.5 px-1 text-label">
        <Dot tone={workflowStatusTone(status)} />
        <SectionHeading as="h3" level="small" className="truncate font-medium">
          {status.label}
        </SectionHeading>
        <span className="text-fg-muted">{cards.length}</span>
      </div>
      {guard && guarded ? (
        <GuardNotice
          guard={guard}
          card={guarded}
          column={column}
          from={sourceStatus(guarded.id)}
          kind={kind}
          onDismiss={onDismissGuard}
          onSendForReview={onSendForReview}
        />
      ) : null}
      {shown.map((c) => card(c))}
      {cards.length === 0 && !guard ? (
        <p className="m-0 px-1 py-2 text-label text-fg-faint">
          {t('features.recordBoard.board.empty')}
        </p>
      ) : null}
      {cards.length > shown.length ? (
        <Button size="sm" variant="quiet" onClick={() => setShowAll(true)}>
          {t('features.recordBoard.board.showMore', {
            count: cards.length - shown.length,
          })}
        </Button>
      ) : null}
    </section>
  )
}

function guardWords(block: Guard['block'], column: BoardColumn) {
  switch (block.reason) {
    case 'return':
      return 'return'
    case 'signature':
      return 'signature'
    case 'unknown_status':
      return 'unknown'
    case 'review':
      if (!block.sendsForReview) return 'reviewOnly'

      return column.status.setBy === 'review' ? 'reviewSets' : 'review'
    default:
      return 'notAllowed'
  }
}

function GuardNotice({
  guard,
  card,
  column,
  from,
  kind,
  onDismiss,
  onSendForReview,
}: {
  guard: Guard
  card: BoardCard
  column: BoardColumn
  from: string
  kind: string
  onDismiss: () => void
  onSendForReview?: (card: BoardCard) => void
}) {
  const values = {
    ref: card.ref,
    status: column.status.label,
    from: statusWord(from, kind),
  }

  const { block } = guard

  const words = guardWords(block, column)

  const base = `features.recordBoard.guard.${words}` as const
  const sends = block.reason === 'review' && block.sendsForReview
  const opens = block.reason === 'signature'

  return (
    <Card
      padding="sm"
      role="status"
      data-testid="board-guard"
      className="flex flex-col gap-2 border-warning-border text-label"
    >
      <b className="font-semibold text-warning-text">{t(`${base}.title`)}</b>
      <span className="text-fg">{t(`${base}.body`, values)}</span>
      <span className="flex flex-wrap gap-1.5">
        {sends && onSendForReview ? (
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onDismiss()
              onSendForReview(card)
            }}
          >
            {t('features.recordBoard.guard.review.action')}
          </Button>
        ) : null}
        {opens && onSendForReview ? (
          <Button size="sm" onClick={() => onSendForReview(card)}>
            {t('features.recordBoard.guard.signature.action', {
              ref: card.ref,
            })}
          </Button>
        ) : null}
        <Button size="sm" variant="quiet" onClick={onDismiss}>
          {t('features.recordBoard.guard.dismiss')}
        </Button>
      </span>
    </Card>
  )
}

function CardFace({
  card,
  linkKind,
  pending = false,
}: {
  card: BoardCard

  linkKind?: string
  pending?: boolean
}) {
  return (
    <Card
      padding="sm"
      className={cn(
        'flex flex-col gap-1.5 text-label',
        pending && 'opacity-60',
      )}
    >
      <span className="flex items-center gap-1.5 font-mono text-caption text-fg-muted">
        {linkKind ? (
          <ObjectLink
            kind={linkKind}
            id={card.id}
            identifier={card.ref}
            className="pointer-events-auto relative z-10"
          />
        ) : (
          <span>{card.ref}</span>
        )}
        {card.locked ? (
          <Icon
            name="lock"
            size={11}
            aria-label={t('features.recordBoard.card.locked')}
          />
        ) : null}
      </span>
      <span className="line-clamp-2 break-words text-body font-medium text-fg">
        {card.title}
      </span>
      {card.detail || card.person ? (
        <span className="flex items-center gap-1.5 text-fg-muted">
          <span className="min-w-0 flex-1 truncate">{card.detail}</span>
          {card.person ? (
            <Avatar
              userId={card.person.id}
              name={card.person.name}
              size="sm"
              aria-hidden
            />
          ) : null}
        </span>
      ) : null}
    </Card>
  )
}

function BoardCardView({
  card,
  linkKind,
  groups,
  currentStatus,
  canMove,
  pending,
  onOpen,
  onMove,
}: {
  card: BoardCard
  linkKind: string
  groups: readonly BoardGroup[]
  currentStatus: string
  canMove: boolean
  pending: boolean
  onOpen: (card: BoardCard, event?: React.MouseEvent) => void
  onMove: (column: BoardColumn) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: card.id,
    disabled: !canMove,
  })

  const openOnEnter = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') onOpen(card)
  }

  return (
    <div
      ref={setNodeRef}
      data-testid="board-card"
      data-record-id={card.id}
      className={cn(
        'group/card relative rounded-md',
        isDragging && 'opacity-40',
      )}
    >
      <button
        type="button"
        className={cn(
          'absolute inset-0 z-0 rounded-md border-0 bg-transparent p-0 text-left',
          canMove && 'cursor-grab touch-manipulation active:cursor-grabbing',
        )}
        onClick={(event) => onOpen(card, event)}
        {...attributes}
        aria-label={card.title}
        {...(canMove ? listeners : { onKeyDown: openOnEnter })}
        aria-roledescription={
          canMove ? t('features.recordBoard.card.dragHint') : undefined
        }
      />
      <div className="pointer-events-none relative">
        <CardFace card={card} linkKind={linkKind} pending={pending} />
      </div>
      {canMove ? (
        <span
          className="absolute bottom-1 right-1 z-10 opacity-0 transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 max-md:opacity-100"

          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <MoveMenu
            card={card}
            groups={groups}
            current={currentStatus}
            onMove={onMove}
          />
        </span>
      ) : null}
    </div>
  )
}

function MoveMenu({
  card,
  groups,
  current,
  onMove,
}: {
  card: BoardCard
  groups: readonly BoardGroup[]
  current: string
  onMove: (column: BoardColumn) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('features.recordBoard.card.move', { ref: card.ref })}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm border-0 bg-surface text-fg-muted hover:bg-surface-hover hover:text-fg max-md:size-8"
      >
        <Icon name="more" size={14} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[220px]">
        {groups.map((group, index) => (
          <DropdownMenuGroup key={group.category}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>
              {t(CATEGORY_WORDS[group.category])}
            </DropdownMenuLabel>
            {group.columns.map((column) => (
              <DropdownMenuItem
                key={column.status.key}
                disabled={!column.inWorkflow || column.status.key === current}
                onClick={() => onMove(column)}
                hint={
                  column.status.key === current
                    ? t('features.recordWorkflows.menu.current')
                    : undefined
                }
              >
                <Dot tone={workflowStatusTone(column.status)} />
                {column.status.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function BoardSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex gap-2 overflow-hidden px-4 py-3 md:px-6"
    >
      {[0, 1, 2, 3].map((n) => (
        <div
          key={n}
          className="flex w-[248px] shrink-0 flex-col gap-1.5 rounded-lg bg-surface-muted p-1.5"
        >
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-[72px] w-full" />
          <Skeleton className="h-[72px] w-full" />
        </div>
      ))}
    </div>
  )
}
