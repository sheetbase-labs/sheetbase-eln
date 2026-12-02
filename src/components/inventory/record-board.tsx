/**
 * A record list as a board: a column for each status of the kind's workflow,
 * grouped by category, with a card for each record.
 *
 * Dragging a card to another column moves the record (`move_record`), the same
 * move the status menu on the record makes, so every rule the workflow keeps
 * holds here too. The board reads those rules ahead of time only to explain
 * a refusal where the card landed: a status a review sets offers "Send for
 * review" instead of moving the card, and a move back asks why.
 *
 * Every card also has a Move to menu, so the board works with a keyboard and
 * on a phone, where a long press picks a card up.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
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
  CATEGORY_TONES,
  fetchRecordWorkflow,
  kindHasWorkflow,
  recordWorkflowKeys,
} from '#/lib/record-workflows'
import { statusWord } from '#/lib/status-words'
import { useWorkflowWordsVersion } from '#/lib/use-workflow-words'
import { cn } from '#/lib/utils'

/** One record on the board. The list supplies these from the rows it already holds. */
export interface BoardCard {
  /** The record's id (`records.id`), which a move names. */
  id: string
  /** Its identifier, such as EXP-0145. */
  ref: string
  title: string
  /** The stored status key. */
  status: string
  /** A line under the title, usually the project. */
  detail?: string | null
  /** Who it belongs to, drawn as their avatar. */
  person?: { id?: string | null; name: string } | null
  /** A signed or archived record stays where it is. */
  locked?: boolean
  /** Stays where it is without a lock mark: nobody may move this card from here. */
  still?: boolean
}

/**
 * A list that moves its cards by a rule of its own, not `move_record`: it says
 * what stops a drop, whether the move asks for a note, and makes the move.
 * Requests use this, since a handler's decision is what moves one.
 */
export interface BoardMoves {
  /** What stops the card going to this column, or null when it may. */
  block: (
    card: BoardCard,
    from: string,
    column: BoardColumn,
  ) => MoveBlock | null
  /** Whether the move asks for a note first. */
  asksWhy: (card: BoardCard, from: string, column: BoardColumn) => boolean
  move: (
    card: BoardCard,
    column: BoardColumn,
    why: string | null,
  ) => Promise<void>
}

/** How many cards a column draws before "Show more": a long Done column stays light. */
const COLUMN_CAP = 30

const CATEGORY_WORDS = {
  not_started: 'features.recordWorkflows.menu.category.not_started',
  active: 'features.recordWorkflows.menu.category.active',
  in_review: 'features.recordWorkflows.menu.category.in_review',
  done: 'features.recordWorkflows.menu.category.done',
  cancelled: 'features.recordWorkflows.menu.category.cancelled',
} as const

/** The pointer decides which column a card is over; the card's edges only when it is off every column. */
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
  /** May the person move records of this list. */
  canWrite: boolean
  /** Opens the way to send a record for review, when this kind has one. */
  onSendForReview?: (card: BoardCard) => void
  /** The list's own way to move a card; without it a card moves by `move_record`. */
  moves?: BoardMoves
  /** What the board is called to a screen reader, when its kind's name does not say it. */
  label?: string
}

export function RecordBoard({
  isLoading = false,
  ...props
}: BoardProps & {
  /** The list's own read is still outstanding. */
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

/**
 * What a move needs and does: the choice a drop or the menu makes, the reason
 * it may ask for, the refusal it may show, and the call itself. A card sits in
 * the status it was just moved to until the list has read the change back.
 */
function useBoardMoves({
  flow,
  kind,
  canWrite,
  own,
}: {
  flow: RecordWorkflow
  kind: string
  canWrite: boolean
  own?: BoardMoves
}) {
  const queryClient = useQueryClient()
  const [moved, setMoved] = useState<ReadonlyMap<string, string>>(new Map())
  const [guard, setGuard] = useState<Guard | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)

  const statusOf = (card: BoardCard) => moved.get(card.id) ?? card.status

  async function run(card: BoardCard, column: BoardColumn, why: string | null) {
    const start =
      !own && isExperimentStart(flow, kind, statusOf(card), column.status.key)

    setGuard(null)
    setMoved((prev) => new Map(prev).set(card.id, column.status.key))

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
      )
      setAsking(null)
      await queryClient.invalidateQueries()
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t('features.recordWorkflows.menu.moveFailed'),
      )
    } finally {
      // A later move of the same card has its own entry; leave that one.
      setMoved((prev) => {
        if (prev.get(card.id) !== column.status.key) return prev

        const next = new Map(prev)
        next.delete(card.id)

        return next
      })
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
    moved,
    guard,
    dismissGuard: () => setGuard(null),
    asking,
    cancelAsking: () => setAsking(null),
    busy: moved.size > 0,
    statusOf,
    run,
    attempt,
  }
}

/** The board of a list that follows the workflow it is given and moves its cards its own way. */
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
  const moves = useBoardMoves({ flow, kind, canWrite, own })
  const { statusOf, moved, guard, asking } = moves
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

  // A kind with no page of its own links through the record page.
  const linkKind = objectPath(kind, 'x') ? kind : 'record'

  const groups = useMemo(
    () =>
      boardGroups(
        flow,
        kind,
        cards.map((card) => moved.get(card.id) ?? card.status),
      ),
    [flow, kind, cards, moved],
  )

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
        // Only a role the lab let manage workflows is offered the way to change one.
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
                      pending={moved.has(c.id)}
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
    >
      <div className="flex h-[22px] items-center gap-1.5 border-b border-border-subtle px-1 text-label text-fg-muted">
        <Dot tone={CATEGORY_TONES[group.category]} />
        {t(CATEGORY_WORDS[group.category])}
      </div>
      <div className="flex items-start gap-2">{children}</div>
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
        <Dot tone={CATEGORY_TONES[status.category]} />
        <h3 className="m-0 min-w-0 truncate text-label font-medium text-fg">
          {status.label}
        </h3>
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

/** What a drop was refused for, where the card landed, and the way forward. */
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
    <div
      role="status"
      data-testid="board-guard"
      className="flex flex-col gap-2 rounded-md border border-warning-border bg-surface p-2.5 text-label"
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
    </div>
  )
}

/** The card as it reads on the board and in the air while it is dragged. */
function CardFace({
  card,
  linkKind,
  pending = false,
}: {
  card: BoardCard
  /** The kind its identifier links through; none while the card is in the air. */
  linkKind?: string
  pending?: boolean
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-1.5 rounded-md border border-border bg-surface px-2.5 py-2 text-label',
        pending && 'opacity-60',
      )}
    >
      <span className="flex items-center gap-1.5 font-mono text-[11px] text-fg-muted">
        {linkKind ? (
          <ObjectLink kind={linkKind} id={card.id} identifier={card.ref} />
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
    </div>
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
    // react-doctor-disable-next-line react-doctor/no-static-element-interactions -- dnd-kit's attributes give the card its button role and focus; the lint cannot see through the spread.
    <div
      ref={setNodeRef}
      data-testid="board-card"
      data-record-id={card.id}
      className={cn(
        'group/card relative rounded-md',
        canMove && 'cursor-grab touch-manipulation active:cursor-grabbing',
        isDragging && 'opacity-40',
      )}
      // A click opens the record, as a row does; a drag does not reach here.
      onClick={(event) => onOpen(card, event)}
      {...attributes}
      tabIndex={0}
      {...(canMove ? listeners : { onKeyDown: openOnEnter })}
      aria-roledescription={
        canMove ? t('features.recordBoard.card.dragHint') : undefined
      }
    >
      <CardFace card={card} linkKind={linkKind} pending={pending} />
      {canMove ? (
        <span
          className="absolute bottom-1 right-1 opacity-0 transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 max-md:opacity-100"
          // The menu is not a drag handle or a click on the card.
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
                <Dot tone={CATEGORY_TONES[column.status.category]} />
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
