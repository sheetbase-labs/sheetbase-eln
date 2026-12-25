import { Suspense, lazy, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'

import { experimentStatus } from '#/components/experiments/experiments-data'
import { PaneHeaderSlot } from '#/components/record-page/pane-header-slot'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { RecordBodySkeleton } from '#/components/ui/page-skeleton'
import { Row, RowList } from '#/components/ui/row'
import { SectionHeading } from '#/components/ui/section-heading'
import { Dot } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import type { PanePageHandle } from '#/components/workspace/pane-page'
import type { HomeTask, HomeTaskKind } from '#/lib/home-plan'
import { recentStatusLabel } from '#/lib/recents'
import type { RecentItem } from '#/lib/recents'
import { formatRelativeTime } from '#/lib/notebook-data'
import { useWideEnough } from '#/lib/use-wide-enough'
import { cn } from '#/lib/utils'
import { t } from '#/copy'
import { recentTone } from './home-recent-tone'

// It brings the whole route tree with it, which a phone never needs here.
const EmbeddedPage = lazy(async () => ({
  default: (await import('#/components/workspace/embedded-page')).EmbeddedPage,
}))

interface QueueItem {
  key: string
  to: string
  identifier: string | null
  title: string
  meta: string
  late: boolean
  tone: Tone
}

const GROUPS: { id: 'review' | 'fix' | 'finish'; kinds: HomeTaskKind[] }[] = [
  { id: 'review', kinds: ['review'] },
  { id: 'fix', kinds: ['dataset', 'material'] },
  { id: 'finish', kinds: ['experiment'] },
]

const ROWS_SHOWN = 10

const pathOf = (href: string) => href.split(/[?#]/, 1)[0]

/** The list and a readable page beside it. Any narrower, rows are plain links. */
const ROOM_FOR_PAGE = 900

function taskTone(task: HomeTask): Tone {
  if (task.kind === 'review') return 'review'

  if (task.kind === 'dataset') return 'bad'

  if (task.kind === 'material') return 'warn'

  return experimentStatus(task.status ?? '').tone
}

const fromTask = (task: HomeTask): QueueItem => ({
  key: task.key,
  to: task.to,
  identifier: task.identifier,
  title: task.title,
  meta: task.meta,
  late: task.late,
  tone: taskTone(task),
})

const fromRecent = (recent: RecentItem): QueueItem => ({
  key: `recent:${recent.kind}:${recent.id}`,
  to: recent.destination,
  identifier: recent.identifier,
  title: recent.label,
  meta: [recentStatusLabel(recent), formatRelativeTime(recent.lastActivityAt)]
    .filter(Boolean)
    .join(' · '),
  late: false,
  tone: recentTone(recent),
})

export function HomeQueue({
  tasks,
  recents,
  reviewCount,
}: {
  tasks: readonly HomeTask[]
  recents: readonly RecentItem[]
  /** Every review waiting, when that is more than the list holds. */
  reviewCount: number | undefined
}) {
  const waiting = GROUPS.map(({ id, kinds }) => ({
    id,
    items: tasks.filter((task) => kinds.includes(task.kind)).map(fromTask),
  }))

  const listed = new Set(
    waiting.flatMap((group) => group.items.map((item) => item.identifier)),
  )

  const groups = [
    ...waiting,
    {
      id: 'continue' as const,
      items: recents
        .filter(
          (recent) => !recent.identifier || !listed.has(recent.identifier),
        )
        .map(fromRecent),
    },
  ].filter((group) => group.items.length > 0)

  // The open item stays open when it leaves the list, so signing a review does
  // not swap the page away under the person.
  const [open, setOpen] = useState(() => groups.at(0)?.items.at(0) ?? null)
  const [openHref, setOpenHref] = useState<string | null>(null)
  // Counts openings, so an item opened again starts from its own page.
  const [opening, setOpening] = useState(0)
  const page = useRef<PanePageHandle | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const beside = useWideEnough(root, ROOM_FOR_PAGE)

  // The page moves on by itself, as from one review to the next, and the list
  // follows it.
  const reached =
    open && openHref && pathOf(openHref) !== pathOf(open.to)
      ? groups
          .flatMap((group) => group.items)
          .find((item) => pathOf(item.to) === pathOf(openHref))
      : undefined

  const shown = reached ?? open

  const show = async (item: QueueItem) => {
    if (item.key === shown?.key) return

    if (page.current && !(await page.current.requestClose())) return

    setOpen(item)
    setOpenHref(null)
    setOpening((count) => count + 1)
  }

  const nothingWaiting = waiting.every((group) => group.items.length === 0)

  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1">
      <nav
        aria-label={t('projects.home.views.queue')}
        className={cn(
          'flex min-w-0 flex-col gap-4 overflow-auto px-2 py-3 max-md:pb-24',
          beside && open
            ? 'w-[340px] shrink-0 border-r border-border'
            : 'flex-1 md:px-4',
        )}
      >
        {nothingWaiting ? (
          <EmptyState
            className="py-4"
            icon="check"
            title={t('projects.home.queue.empty')}
            description={t('projects.home.queue.emptyBody')}
          />
        ) : null}
        {groups.map((group) => {
          const more =
            group.id === 'review' &&
            reviewCount !== undefined &&
            reviewCount > group.items.length

          return (
            <section key={group.id} className="flex flex-col gap-1">
              <SectionHeading
                level="small"
                className="px-2"
                count={
                  group.id === 'continue'
                    ? undefined
                    : more
                      ? reviewCount
                      : group.items.length
                }
                action={
                  more ? (
                    <Link
                      to="/inbox"
                      search={{ type: 'reviews' }}
                      className="text-label"
                    >
                      {t('projects.home.queue.allReviews')}
                    </Link>
                  ) : undefined
                }
              >
                {t(`projects.home.queue.${group.id}`)}
              </SectionHeading>
              <RowList limit={ROWS_SHOWN} className="gap-0">
                {group.items.map((item) => (
                  <QueueRow
                    key={item.key}
                    item={item}
                    current={beside && item.key === shown?.key}
                    onOpen={beside ? () => void show(item) : undefined}
                  />
                ))}
              </RowList>
            </section>
          )
        })}
      </nav>
      {open && beside ? (
        <>
          <PaneHeaderSlot>
            <Button
              size="sm"
              variant="quiet"
              nativeButton={false}
              render={<Link to={openHref ?? open.to} role="link" />}
            >
              {t('projects.home.queue.openPage')}
            </Button>
          </PaneHeaderSlot>
          <Suspense
            fallback={
              <div className="min-w-0 flex-1 p-6">
                <RecordBodySkeleton />
              </div>
            }
          >
            <EmbeddedPage
              key={opening}
              href={open.to}
              label={shown?.identifier ?? shown?.title ?? ''}
              onLocationChange={setOpenHref}
              onReady={(handle) => {
                page.current = handle
              }}
            />
          </Suspense>
        </>
      ) : null}
    </div>
  )
}

function QueueRow({
  item,
  current,
  onOpen,
}: {
  item: QueueItem
  current: boolean
  onOpen?: () => void
}) {
  return (
    <Row
      to={item.to}
      onClick={onOpen}
      aria-current={current || undefined}
      className={cn(current && 'bg-selection hover:bg-selection')}
      leading={<Dot tone={item.tone} />}
      title={
        item.identifier ? (
          <>
            <span className="mono font-normal text-fg-muted">
              {item.identifier}
            </span>{' '}
            {item.title}
          </>
        ) : (
          item.title
        )
      }
      meta={
        <span className={cn(item.late && 'text-danger-text')}>{item.meta}</span>
      }
    />
  )
}
