import { formatDay, formatLongDay, formatWeekday } from '#/lib/format-date'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router'

import { useDisplayTimeZone } from '#/lib/display-time-zone'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Tabs } from '#/components/ui/tabs'
import { EmptyState } from '#/components/ui/empty-state'
import { ObjectLink } from '#/components/ui/object-link'
import { Icon } from '#/components/icons'
import { toast } from '#/components/ui/sonner'
import { BookDialog } from '#/components/schedule/book-dialog'
import { SubscribeDialog } from '#/components/schedule/subscribe-dialog'
import { EditBookingDialog } from '#/components/schedule/edit-booking-dialog'
import type { BookingEditChange } from '#/components/schedule/edit-booking-dialog'
import {
  useBookingSamples,
  useExperimentSamples,
  useRangeBookings,
  useScheduleInstruments,
  toScheduleBooking,
} from '#/components/schedule/schedule-data'
import type {
  BookableSample,
  BookingSample,
  ScheduleBooking,
  ScheduleInstrument,
} from '#/components/schedule/schedule-data'
import { useWorkspaceMemberNames } from '#/components/projects/project-data'
import { homeIsoDay } from '#/lib/home-plan'
import {
  cancelBooking,
  describeCalendarError,
  editBooking,
} from '#/lib/calendar'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchPartsInRange,
  partQueryKeys,
  partTitle,
} from '#/lib/experiment-parts'
import type { DuePart } from '#/lib/experiment-parts'
import { describeRepeatResult } from '#/lib/recurring'
import type { RepeatResult } from '#/lib/recurring'
import { RepeatingDialog } from '#/components/recurring/repeating-dialog'
import { isUuid } from '#/lib/identifier-resolution'
import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'
import { cn } from '#/lib/utils'
import { now as appNow } from '#/lib/clock'
import { dateTimeFormat } from '#/lib/intl-cache'
import { t } from '#/copy'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { ListHeader } from '#/components/inventory/list'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { DescriptionList } from '#/components/ui/layout'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const parse = (s: string) => new Date(`${s}T12:00:00Z`)

const addDays = (s: string, n: number) => {
  const d = parse(s)
  d.setUTCDate(d.getUTCDate() + n)

  return iso(d)
}

const monday = (s: string) => {
  const d = parse(s)

  return addDays(s, -((d.getUTCDay() + 6) % 7))
}

const UTC = { timeZone: 'UTC' } as const

const toMin = (time: string) => {
  const [h, m] = time.split(':').map(Number)

  return h * 60 + m
}

const DAY_START = 8 * 60
const DAY_END = 18 * 60

function InstrumentLabel({ instrument }: { instrument: ScheduleInstrument }) {
  if (instrument.space) {
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        {instrument.displayId ? (
          <span className="mono shrink-0 text-label text-fg-muted">
            {instrument.displayId}
          </span>
        ) : null}
        <span className="truncate" title={instrument.name}>
          {instrument.name}
        </span>
      </span>
    )
  }

  return (
    <Link
      to="/instruments/$instrumentId"
      params={{ instrumentId: instrument.id }}
      className="flex min-w-0 items-center gap-1.5"
    >
      {instrument.displayId ? (
        <span className="mono shrink-0 text-label text-fg-muted">
          {instrument.displayId}
        </span>
      ) : null}
      <span className="truncate" title={instrument.name}>
        {instrument.name}
      </span>
      {instrument.outOfService ? (
        <span className="shrink-0 text-label text-warning-text">
          {t('library.instruments.outOfService.status')}
        </span>
      ) : null}
    </Link>
  )
}

const Route = getRouteApi('/schedule')

function useScheduleScreen({
  book,
  experiment,
  returnTo,
}: {
  book: string | undefined
  experiment: string | undefined
  returnTo: string | undefined
}) {
  const { context } = Route.useRouteContext()
  const navigate = useNavigate()

  const forExperiment = useQuery({
    queryKey: ['ui-port', 'schedule-experiment', experiment ?? ''],
    queryFn: async () => {
      const filter = isUuid(experiment ?? '')
        ? `id=eq.${experiment}`
        : `identifier=eq.${encodeURIComponent(experiment ?? '')}`

      const rows = await notebookDataClient.list<{
        id: string
        identifier: string
        title: string
        project_id: string | null
      }>(
        'records',
        `?${filter}&kind=eq.experiment&select=id,identifier,title,project_id&limit=1`,
      )

      return rows.at(0) ?? null
    },
    enabled: Boolean(experiment),
  })

  const experimentSamples = useExperimentSamples(forExperiment.data?.id)

  const bookingTitle = forExperiment.data
    ? `${forExperiment.data.identifier} ${forExperiment.data.title}`
    : undefined

  const workspaceId = context.workspace?.id

  const workspaceQuery = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
    enabled: Boolean(workspaceId),
  })

  const timeZone = useDisplayTimeZone(workspaceQuery.data?.timezone)
  const today = useMemo(() => homeIsoDay(appNow(), timeZone), [timeZone])

  const nowMinute = useMemo(() => {
    const parts = dateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(appNow())

    const part = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0)

    return part('hour') * 60 + part('minute')
  }, [timeZone])

  const [view, setView] = useState<'week' | 'day'>('week')
  const [anchor, setAnchor] = useState<string>(today)
  const [added, setAdded] = useState<ScheduleBooking[]>([])

  const queryClient = useQueryClient()
  const [openBookingId, setOpenBookingId] = useState<string | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelledIds, setCancelledIds] = useState<Set<string>>(new Set())

  const [edited, setEdited] = useState<Map<string, ScheduleBooking>>(new Map())

  const [editRetry, setEditRetry] = useState<{
    id: string
    change: BookingEditChange
  } | null>(null)

  const weekStart = view === 'day' ? anchor : monday(anchor)
  const weekEnd = addDays(weekStart, 7)

  const phoneDay = phoneDayFor({ view, anchor, today, weekStart, weekEnd })

  const rangeFrom = weekStart
  const rangeTo = addDays(weekStart, view === 'day' ? 1 : 7)
  const instrumentsQuery = useScheduleInstruments(workspaceId)

  const bookingsQuery = useRangeBookings(
    workspaceId,
    `${rangeFrom}T00:00:00.000Z`,
    `${rangeTo}T00:00:00.000Z`,
  )

  const instruments: ScheduleInstrument[] = instrumentsQuery.data ?? []
  const instrumentNames = new Map(instruments.map((i) => [i.id, i.name]))
  const membersQuery = useWorkspaceMemberNames()
  const meId = context.user.id
  const memberNames = membersQuery.data

  const fetched = bookingsQuery.data ?? []
  const fetchedIds = new Set(fetched.map((b) => b.id))

  const bookings = visibleBookings({
    fetched,
    added,
    fetchedIds,
    cancelledIds,
    edited,
    meId,
    memberNames,
  })

  const mineCount = bookings.filter((b) => b.mine).length

  const bookingSamples = useBookingSamples(
    bookings.flatMap((b) => (b.date === today ? [b.id] : [])),
  )

  const partsDue = useQuery({
    queryKey: partQueryKeys.inRange(rangeFrom, rangeTo),
    queryFn: () => fetchPartsInRange(notebookDataClient, rangeFrom, rangeTo),
  })

  const go = (dir: -1 | 0 | 1) => {
    setAnchor(
      dir === 0 ? today : addDays(weekStart, dir * (view === 'day' ? 1 : 7)),
    )
  }

  const selectedBooking = bookings.find((b) => b.id === openBookingId) ?? null

  const selectedBookingSamples = useBookingSamples(
    selectedBooking ? [selectedBooking.id] : [],
  )

  const selectedExperimentSamples = useExperimentSamples(
    selectedBooking?.experiment?.id,
  )

  const selectedInstrument = selectedBooking
    ? instruments.find((i) => i.id === selectedBooking.resourceId)
    : undefined

  const openBooking = (id: string) => {
    setOpenBookingId(id)
    setCancelError(null)
  }

  // Cancelling takes the booking off the calendar at once and saves behind.
  // If the server refuses, it comes back and the reason is shown.
  const cancelSelected = async () => {
    if (!selectedBooking) return

    const { id } = selectedBooking
    const undone = added.find((b) => b.id === id)

    setCancelError(null)
    setCancelledIds((prev) => new Set(prev).add(id))
    setAdded((items) => items.filter((b) => b.id !== id))
    setOpenBookingId(null)

    const outcome = await cancelBookingAndReport(id)

    if (outcome.cancelled) {
      void queryClient.invalidateQueries({ queryKey: ['schedule', 'bookings'] })
      toast(t('projects.schedulePage.cancelled'))

      return
    }

    setCancelledIds((prev) => {
      const next = new Set(prev)
      next.delete(id)

      return next
    })

    if (undone) setAdded((items) => [...items, undone])
    toast.error(outcome.error)
    setCancelError(outcome.error)
    setOpenBookingId(id)
  }

  // An edit shows at once and saves behind. If the server refuses (the
  // instrument is taken, say), the booking goes back, the reason is shown and
  // the edit dialog reopens with what was typed.
  const editSelected = async (change: BookingEditChange) => {
    if (!selectedBooking) return

    const base = selectedBooking
    const { id } = base

    setEditRetry(null)

    setEdited((current) =>
      new Map(current).set(id, {
        ...base,
        title: change.title,
        date: change.date,
        start: change.start,
        end: change.end,
        notes: change.notes,
      }),
    )

    setOpenBookingId(null)

    try {
      const wire = await editBooking(notebookDataClient, {
        bookingId: id,
        title: change.title,
        startsAt: change.startsAt,
        endsAt: change.endsAt,
        timezone: base.timezone,
        notes: change.notes,
        expectedMetadataVersion: base.metadataVersion,
        samples: change.samples,
      })

      setEdited((current) => new Map(current).set(id, toScheduleBooking(wire)))
      void queryClient.invalidateQueries({ queryKey: ['schedule'] })
      toast(t('projects.schedulePage.updated'))
    } catch (cause) {
      const reason = describeCalendarError(cause)

      setEdited((current) => {
        const next = new Map(current)
        next.delete(id)

        return next
      })

      toast.error(reason)
      setEditRetry({ id, change })
      setOpenBookingId(id)
    }
  }

  const instrumentsUsed = new Set(bookings.map((b) => b.resourceId)).size

  const subtitle = scheduleSubtitle({
    view,
    anchor,
    weekStart,
    mineCount,
    instrumentsUsed,
    bookingsLoaded: bookingsQuery.isSuccess,
  })

  return {
    context,
    book,
    experiment,
    returnTo,
    navigate,
    queryClient,
    forExperiment,
    experimentSamples,
    bookingTitle,
    workspaceId,
    today,
    nowMinute,
    view,
    setView,
    anchor,
    setAnchor,
    bookings,
    instrumentNames,
    instruments: instrumentsQuery.data ?? [],
    partsDue,
    bookingSamples,
    phoneDay,
    weekStart,
    go,
    subtitle,
    openBooking,
    selectedBooking,
    selectedInstrument,
    selectedBookingSamples,
    selectedExperimentSamples,
    cancelError,
    setOpenBookingId,
    setCancelError,
    cancelSelected,
    editSelected,
    editRetry,
    setEditRetry,
    setEdited,
    setAdded,
    toast,
    loadError: instrumentsQuery.error ?? bookingsQuery.error,
    reload: () => {
      void instrumentsQuery.refetch()
      void bookingsQuery.refetch()
    },
    instrumentsLoaded: instrumentsQuery.isSuccess,
    bookingsLoaded: bookingsQuery.isSuccess,
  }
}

export function Schedule() {
  const { book, experiment, returnTo, new: openNew } = Route.useSearch()
  const navigate = Route.useNavigate()
  const screen = useScheduleScreen({ book, experiment, returnTo })

  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      <ScheduleToolbar
        subtitle={screen.subtitle}
        view={screen.view}
        onView={screen.setView}
        onGo={screen.go}
        instruments={screen.instruments}
        instrumentNames={screen.instrumentNames}
        workspaceId={screen.workspaceId}
        anchor={screen.anchor}
        today={screen.today}
        bookedResourceId={screen.book}
        autoOpenBooking={openNew === true}
        onBookingAutoOpened={() =>
          void navigate({
            search: (current) => ({ ...current, new: undefined }),
            replace: true,
          })
        }
        experiment={screen.experiment}
        experimentRecord={screen.forExperiment.data ?? null}
        experimentSamples={screen.experimentSamples.data}
        bookingTitle={screen.bookingTitle}
        onBooked={(b) => {
          screen.setAdded((a) => [...a, b])
          void screen.queryClient.invalidateQueries({ queryKey: ['schedule'] })
          screen.toast(t('projects.schedulePage.booked'))

          if (screen.returnTo) void screen.navigate({ to: screen.returnTo })
        }}
        onRepeated={({ result }) => {
          void screen.queryClient.invalidateQueries({ queryKey: ['schedule'] })
          void screen.queryClient.invalidateQueries({ queryKey: ['recurring'] })
          screen.toast(describeRepeatResult('booking', result))
        }}
        onCancel={() => {
          if (screen.returnTo) void screen.navigate({ to: screen.returnTo })
        }}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-4 pb-6 pt-[18px] md:px-6">
        {screen.loadError ? (
          <ListLoadError
            list={t('common.lists.schedule')}
            error={screen.loadError}
            onRetry={screen.reload}
          />
        ) : (
          <ScheduleBody
            instruments={screen.instruments}
            instrumentsLoaded={screen.instrumentsLoaded}
            bookingsLoaded={screen.bookingsLoaded}
            bookings={screen.bookings}
            view={screen.view}
            anchor={screen.anchor}
            phoneDay={screen.phoneDay}
            today={screen.today}
            nowMinute={screen.nowMinute}
            weekStart={screen.weekStart}
            onSelect={screen.openBooking}
            onDay={(day) => {
              screen.setView('day')
              screen.setAnchor(day)
            }}
            parts={screen.partsDue.data ?? []}
            materials={screen.bookingSamples.data ?? []}
          />
        )}
      </div>

      <BookingDetailsDialog
        booking={screen.selectedBooking}
        instrument={screen.selectedInstrument}
        bookingSamples={screen.selectedBookingSamples.data ?? []}
        experimentSamples={screen.selectedExperimentSamples.data ?? []}
        cancelError={screen.cancelError}
        onClose={() => {
          screen.setOpenBookingId(null)
          screen.setCancelError(null)
          screen.setEditRetry(null)
        }}
        onCancel={() => void screen.cancelSelected()}
        onEdit={(change) => void screen.editSelected(change)}
        retry={screen.editRetry}
      />
    </div>
  )
}

async function cancelBookingAndReport(
  bookingId: string,
): Promise<{ cancelled: true } | { cancelled: false; error: string }> {
  try {
    await cancelBooking(notebookDataClient, { bookingId })

    return { cancelled: true }
  } catch (error) {
    return { cancelled: false, error: describeCalendarError(error) }
  }
}

function visibleBookings({
  fetched,
  added,
  fetchedIds,
  cancelledIds,
  edited,
  meId,
  memberNames,
}: {
  fetched: ScheduleBooking[]
  added: ScheduleBooking[]
  fetchedIds: Set<string>
  cancelledIds: Set<string>
  edited: Map<string, ScheduleBooking>
  meId: string
  memberNames: Map<string, string> | undefined
}): ScheduleBooking[] {
  const colleague = t('projects.schedulePage.colleague')

  return [...fetched, ...added.filter((b) => !fetchedIds.has(b.id))]
    .flatMap((b) => (cancelledIds.has(b.id) ? [] : [edited.get(b.id) ?? b]))
    .map((b) => ({
      ...b,
      mine: Boolean(meId && b.createdByUserId === meId),
      who: b.createdByUserId
        ? (memberNames?.get(b.createdByUserId) ?? colleague)
        : colleague,
    }))
}

function scheduleSubtitle({
  view,
  anchor,
  weekStart,
  mineCount,
  instrumentsUsed,
  bookingsLoaded,
}: {
  view: 'week' | 'day'
  anchor: string
  weekStart: string
  mineCount: number
  instrumentsUsed: number
  bookingsLoaded: boolean
}): string {
  // Until the bookings arrive there is nothing to say about how many there are.
  const tail = !bookingsLoaded
    ? ''
    : (mineCount
        ? t('projects.schedulePage.mine', { count: mineCount })
        : t('projects.schedulePage.noneMine')) +
      (instrumentsUsed
        ? t('projects.schedulePage.instrumentsUsed', { count: instrumentsUsed })
        : '')

  if (view === 'day') return `${formatLongDay(parse(anchor), UTC)}${tail}`

  return (
    t('projects.schedulePage.weekOf', {
      date: formatDay(parse(weekStart), UTC),
    }) + tail
  )
}

function phoneDayFor({
  view,
  anchor,
  today,
  weekStart,
  weekEnd,
}: {
  view: 'week' | 'day'
  anchor: string
  today: string
  weekStart: string
  weekEnd: string
}): string {
  if (view === 'day') return anchor

  return today >= weekStart && today < weekEnd ? today : weekStart
}

function ScheduleBody({
  instruments,
  instrumentsLoaded,
  bookingsLoaded,
  bookings,
  view,
  anchor,
  phoneDay,
  today,
  nowMinute,
  weekStart,
  onSelect,
  onDay,
  parts,
  materials,
}: {
  instruments: ScheduleInstrument[]
  instrumentsLoaded: boolean
  bookingsLoaded: boolean
  bookings: ScheduleBooking[]
  view: 'week' | 'day'
  anchor: string
  phoneDay: string
  today: string
  nowMinute: number
  weekStart: string
  onSelect: (id: string) => void
  onDay: (day: string) => void
  parts: Awaited<ReturnType<typeof fetchPartsInRange>>
  materials: BookingSample[]
}) {
  return (
    <>
      {instrumentsLoaded && instruments.length === 0 ? (
        <EmptyState
          icon="flask"
          title={t('projects.schedulePage.noInstruments.title')}
          description={t('projects.schedulePage.noInstruments.body')}
          action={
            <Button
              size="sm"
              nativeButton={false}
              render={<Link to="/instruments" />}
            >
              {t('projects.schedulePage.noInstruments.open')}
            </Button>
          }
        />
      ) : (
        <>
          <PhoneDay
            day={phoneDay}
            instruments={instruments}
            bookings={bookings}
            onSelect={onSelect}
          />
          {view === 'day' ? (
            <DayGrid
              day={anchor}
              instruments={instruments}
              bookings={bookings}
              onSelect={onSelect}
              nowMinute={anchor === today ? nowMinute : null}
            />
          ) : (
            <WeekGrid
              start={weekStart}
              instruments={instruments}
              bookings={bookings}
              onSelect={onSelect}
              onDay={onDay}
              today={today}
            />
          )}
        </>
      )}

      <PartsDue parts={parts} today={today} />

      {bookings.length > 0 ? (
        <Materials materials={materials} />
      ) : bookingsLoaded && instruments.length > 0 ? (
        <p className="m-0 text-label text-fg-muted">
          {t('projects.schedulePage.nothingBooked')}
        </p>
      ) : null}
    </>
  )
}

function ScheduleToolbar({
  subtitle,
  view,
  onView,
  onGo,
  instruments,
  instrumentNames,
  workspaceId,
  anchor,
  today,
  bookedResourceId,
  autoOpenBooking,
  onBookingAutoOpened,
  experiment,
  experimentRecord,
  experimentSamples,
  bookingTitle,
  onBooked,
  onRepeated,
  onCancel,
}: {
  autoOpenBooking: boolean
  onBookingAutoOpened: () => void
  subtitle: string
  view: 'week' | 'day'
  onView: (view: 'week' | 'day') => void
  onGo: (direction: -1 | 0 | 1) => void
  instruments: ScheduleInstrument[]
  instrumentNames: Map<string, string>
  workspaceId: string | undefined
  anchor: string
  today: string
  bookedResourceId: string | undefined
  experiment: string | undefined
  experimentRecord: {
    id: string
    identifier: string
    title: string
    project_id: string | null
  } | null
  experimentSamples: BookableSample[] | undefined
  bookingTitle: string | undefined
  onBooked: (booking: ScheduleBooking) => void
  onRepeated: (event: { result: RepeatResult }) => void
  onCancel: () => void
}) {
  return (
    <>
      {/* The pane header already names the page on a desktop pane, as on every
          list; the dates are what this row adds. */}
      <ListHeader
        title={t('projects.schedulePage.title')}
        tabs={
          <div className="flex flex-wrap items-center gap-3">
            <Tabs
              mode="state"
              variant="segment"
              label={t('projects.schedulePage.view')}
              value={view}
              onValueChange={(next) => {
                if (next === 'day' || next === 'week') onView(next)
              }}
              items={[
                { key: 'day', label: t('projects.schedulePage.day') },
                { key: 'week', label: t('projects.schedulePage.week') },
              ]}
            />
            <span className="text-body text-fg-muted">{subtitle}</span>
          </div>
        }
        actions={
          <>
            <Button
              size="icon"
              aria-label={
                view === 'day'
                  ? t('projects.schedulePage.previousDay')
                  : t('projects.schedulePage.previousWeek')
              }
              onClick={() => onGo(-1)}
            >
              <Icon name="chevronRight" size={12} className="rotate-180" />
            </Button>
            <Button size="sm" data-main onClick={() => onGo(0)}>
              {t('projects.schedulePage.today')}
            </Button>
            <Button
              size="icon"
              aria-label={
                view === 'day'
                  ? t('projects.schedulePage.nextDay')
                  : t('projects.schedulePage.nextWeek')
              }
              onClick={() => onGo(1)}
            >
              <Icon name="chevronRight" size={12} />
            </Button>
            <SubscribeDialog instruments={instruments} />
            <RepeatingDialog
              kind="booking"
              workspaceId={workspaceId}
              names={instrumentNames}
            />
          </>
        }
      />
      {/* Outside the header: a phone draws the header actions twice, and this
          dialog can open itself. */}
      <BookDialog
        instruments={instruments}
        workspaceId={workspaceId}
        defaultDate={view === 'day' ? anchor : addDays(today, 3)}
        defaultResourceId={bookedResourceId}
        defaultOpen={Boolean(bookedResourceId) || Boolean(experiment)}
        autoOpen={autoOpenBooking}
        trigger={false}
        onAutoOpened={onBookingAutoOpened}
        defaultTitle={bookingTitle}
        experiment={
          experimentRecord
            ? {
                ...experimentRecord,
                projectId: experimentRecord.project_id,
              }
            : undefined
        }
        sampleOptions={experimentSamples}
        onCancel={onCancel}
        onRepeated={onRepeated}
        onBooked={onBooked}
      />
    </>
  )
}

function BookingFacts({
  booking,
  instrument,
  bookingSamples,
}: {
  booking: ScheduleBooking
  instrument: ScheduleInstrument | undefined
  bookingSamples: BookingSample[]
}) {
  return (
    <DescriptionList
      labelWidth={92}
      className="gap-x-2 gap-y-1.5 text-body"
      items={[
        [
          t('projects.bookDialog.instrument'),
          instrument
            ? `${instrument.displayId ? `${instrument.displayId} · ` : ''}${instrument.name}`
            : '—',
        ],
        [
          t('projects.bookDialog.date'),
          formatLongDay(parse(booking.date), UTC),
        ],
        [
          t('projects.schedulePage.time'),
          <span key="time" className="num">
            {booking.start}–{booking.end} ({booking.timezone})
          </span>,
        ],
        [
          t('projects.schedulePage.bookedBy'),
          booking.mine ? t('projects.schedulePage.you') : booking.who,
        ],
        ...(booking.experiment
          ? [
              [
                t('projects.schedulePage.experiment'),
                <span key="experiment">
                  <ObjectLink
                    kind="experiment"
                    id={booking.experiment.id}
                    identifier={booking.experiment.identifier}
                  />{' '}
                  {booking.experiment.title}
                </span>,
              ] satisfies [React.ReactNode, React.ReactNode],
            ]
          : []),
        ...(bookingSamples.length
          ? [
              [
                t('projects.schedulePage.samples'),
                <span key="samples" className="flex flex-col gap-0.5">
                  {bookingSamples.map((sample) => (
                    <span key={sample.id}>
                      <ObjectLink
                        kind="sample"
                        id={sample.sampleRecordId}
                        identifier={sample.identifier}
                      />{' '}
                      {sample.title}
                    </span>
                  ))}
                </span>,
              ] satisfies [React.ReactNode, React.ReactNode],
            ]
          : []),
        ...(booking.notes
          ? [
              [t('projects.editBooking.notes'), booking.notes] satisfies [
                React.ReactNode,
                React.ReactNode,
              ],
            ]
          : []),
      ]}
    />
  )
}

function BookingDetailsDialog({
  booking,
  instrument,
  bookingSamples,
  experimentSamples,
  cancelError,
  onClose,
  onCancel,
  onEdit,
  retry,
}: {
  booking: ScheduleBooking | null
  instrument: ScheduleInstrument | undefined
  bookingSamples: BookingSample[]
  experimentSamples: BookableSample[]
  cancelError: string | null
  onClose: () => void
  onCancel: () => void
  onEdit: (change: BookingEditChange) => void
  retry: { id: string; change: BookingEditChange } | null
}) {
  const [editing, setEditing] = useState(false)

  // A refused edit reopens its dialog with what was typed.
  const retrying = retry && booking?.id === retry.id ? retry.change : null
  const [seenRetry, setSeenRetry] = useState<typeof retry>(null)

  if (retry !== seenRetry) {
    setSeenRetry(retry)

    if (retry) setEditing(true)
  }

  return (
    <>
      <Dialog
        open={Boolean(booking)}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
      >
        <DialogContent className="w-[min(420px,calc(100vw-32px))]">
          <DialogHeader
            title={t('projects.schedulePage.booking')}
            description={booking?.title}
          />
          <DialogBody>
            {booking ? (
              <BookingFacts
                booking={booking}
                instrument={instrument}
                bookingSamples={bookingSamples}
              />
            ) : null}
            {cancelError ? (
              <p role="alert" className="m-0 text-label text-danger-text">
                {cancelError}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button />}>
              {t('projects.schedulePage.keep')}
            </DialogClose>
            <Button onClick={() => setEditing(true)}>
              {t('projects.schedulePage.edit')}
            </Button>
            <Button variant="danger-fill" onClick={onCancel}>
              {t('projects.schedulePage.cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {editing && booking ? (
        <EditBookingDialog
          booking={booking}
          sampleOptions={mergeSamples(experimentSamples, bookingSamples)}
          currentSampleIds={bookingSamples.flatMap((s) =>
            s.sampleRecordId ? [s.sampleRecordId] : [],
          )}
          typed={retrying}
          onClose={() => setEditing(false)}
          onSaved={() => setEditing(false)}
          onSubmit={(change) => {
            setEditing(false)
            onEdit(change)
          }}
        />
      ) : null}
    </>
  )
}

function mergeSamples(
  fromExperiment: BookableSample[],
  onBooking: BookingSample[],
): BookableSample[] {
  const byId = new Map(fromExperiment.map((s) => [s.id, s]))

  for (const sample of onBooking) {
    if (sample.sampleRecordId && !byId.has(sample.sampleRecordId))
      byId.set(sample.sampleRecordId, {
        id: sample.sampleRecordId,
        identifier: sample.identifier,
        title: sample.title,
      })
  }

  return [...byId.values()]
}

interface DayWindow {
  start: number
  end: number
}

function dayWindow(dayBookings: ScheduleBooking[]): DayWindow {
  let start = DAY_START
  let end = DAY_END

  for (const booking of dayBookings) {
    const from = toMin(booking.start)
    const to = toMin(booking.end)

    if (!Number.isFinite(from) || !Number.isFinite(to)) continue
    start = Math.min(start, Math.floor(from / 60) * 60)
    end = Math.max(end, Math.ceil(to / 60) * 60)
  }

  return { start, end: Math.max(end, start + 60) }
}

function DayGrid({
  day,
  instruments,
  bookings,
  onSelect,
  nowMinute = null,
}: {
  day: string
  instruments: ScheduleInstrument[]
  bookings: ScheduleBooking[]
  onSelect: (id: string) => void

  nowMinute?: number | null
}) {
  const dayBookings = bookings.filter((b) => b.date === day)
  const bounds = dayWindow(dayBookings)
  const span = bounds.end - bounds.start
  const position = (time: string) => ((toMin(time) - bounds.start) / span) * 100

  const hours = Array.from({ length: span / 60 }, (_, i) => {
    const hour = bounds.start + i * 60

    return `${String(hour / 60).padStart(2, '0')}:00`
  })

  const closed = dayBookings.length === 0

  return (
    <section
      aria-label={t('projects.schedulePage.grid')}
      className="overflow-x-auto rounded-md border border-border max-md:hidden"
    >
      <div className="relative min-w-[780px]">
        <div className="grid grid-cols-[240px_1fr]">
          <div className="h-6 border-b border-border bg-surface-muted" />
          <div className="relative h-6 border-b border-border bg-surface-muted">
            {hours.map((h) => (
              <span
                key={h}
                className="num absolute top-1 text-caption text-fg-muted"
                style={{ left: `calc(${position(h)}% + 4px)` }}
              >
                {h}
              </span>
            ))}
          </div>
          {instruments.map((ins, r) => (
            <div key={ins.id} className="contents">
              <div
                className={cn(
                  'flex h-12 items-center px-2.5 text-body font-medium',
                  r < instruments.length - 1 && 'border-b border-border-subtle',
                )}
              >
                <InstrumentLabel instrument={ins} />
              </div>
              <ul
                className={cn(
                  'relative m-0 h-12 list-none p-0',
                  r < instruments.length - 1 && 'border-b border-border-subtle',
                )}
                aria-label={ins.name}
              >
                <li aria-hidden="true" className="contents">
                  {hours.map((h) => (
                    <span
                      key={h}
                      className="absolute inset-y-0 w-px bg-border-subtle"
                      style={{ left: `${position(h)}%` }}
                    />
                  ))}
                </li>
                {dayBookings
                  .filter((b) => b.resourceId === ins.id)
                  .map((b) => (
                    <li
                      key={b.id}
                      className="absolute inset-y-1"
                      style={{
                        left: `calc(${position(b.start)}% + 1px)`,
                        width: `calc(${position(b.end) - position(b.start)}% - 2px)`,
                      }}
                    >
                      <Button
                        onClick={() => onSelect(b.id)}
                        title={t('projects.schedulePage.bookingTitle', {
                          start: b.start,
                          end: b.end,
                          who: b.mine
                            ? t('projects.schedulePage.youLower')
                            : (b.who ?? ''),
                          title: b.title,
                        })}
                        className={cn(
                          'h-full w-full flex-col items-stretch justify-center gap-0 overflow-hidden rounded-sm px-1.5 text-left text-label leading-[15px] font-normal max-md:h-full max-md:px-1.5',
                          b.mine
                            ? 'border-border-strong bg-selection text-fg hover:bg-selection'
                            : 'border-border bg-surface-muted text-fg-muted hover:bg-surface-muted hover:text-fg-muted',
                        )}
                      >
                        <span className="block truncate font-medium">
                          {b.title}
                        </span>
                        <span className="num block truncate text-caption text-fg-muted">
                          {b.start}–{b.end} ·{' '}
                          {b.mine ? t('projects.schedulePage.you') : b.who}
                        </span>
                      </Button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
        {nowMinute !== null &&
        nowMinute >= bounds.start &&
        nowMinute <= bounds.end ? (
          <div
            aria-hidden="true"
            data-testid="schedule-now"
            className="pointer-events-none absolute bottom-0 left-[240px] right-0 top-0"
          >
            <div
              className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-danger-text"
              style={{
                left: `${((nowMinute - bounds.start) / span) * 100}%`,
              }}
            >
              <span className="absolute -left-1 top-0 size-2.5 -translate-x-px rounded-full bg-danger-text" />
            </div>
          </div>
        ) : null}
        {closed ? (
          <div
            className={cn(
              'absolute bottom-0 left-[240px] right-0 top-6 flex items-center justify-center',
            )}
          >
            <Card padding="sm" className="text-center">
              <div className="font-medium">
                {t('projects.schedulePage.noBookingsOn', {
                  day: formatWeekday(parse(day), { ...UTC, long: true }),
                })}
              </div>
              <div className="mt-0.5 text-label text-fg-muted">
                {t('projects.schedulePage.tentative')}
              </div>
            </Card>
          </div>
        ) : null}
      </div>
    </section>
  )
}

function isWeekend(day: string) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay()

  return weekday === 0 || weekday === 6
}

function WeekGrid({
  start,
  instruments,
  bookings,
  onSelect,
  onDay,
  today,
}: {
  start: string
  instruments: ScheduleInstrument[]
  bookings: ScheduleBooking[]
  onSelect: (id: string) => void
  onDay: (d: string) => void
  today: string
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))

  return (
    <section
      aria-label={t('projects.schedulePage.grid')}
      className="max-md:hidden"
    >
      <TableBox>
        <Table className="num table-fixed text-label">
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-[240px]">
                <span className="sr-only">
                  {t('projects.bookDialog.instrument')}
                </span>
              </TableHead>
              {days.map((x) => (
                <TableHead
                  key={x}
                  scope="col"
                  className={cn(
                    'border-l border-border',
                    x === today && 'bg-selection text-fg',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onDay(x)}
                    className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-inherit hover:text-link"
                    aria-label={t('projects.schedulePage.openDay', {
                      day: formatLongDay(parse(x), UTC),
                    })}
                  >
                    {formatWeekday(parse(x), { ...UTC, day: true })}
                    {x === today ? (
                      <span className="ml-1.5 text-label font-normal text-fg-muted">
                        {t('projects.schedulePage.today')}
                      </span>
                    ) : null}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {instruments.map((ins, r) => (
              <TableRow key={ins.id}>
                <TableHead
                  scope="row"
                  className={cn(
                    'h-auto bg-transparent align-top text-body text-fg',
                    r === instruments.length - 1 && 'border-b-0',
                  )}
                >
                  <div className="flex h-9 items-center">
                    <InstrumentLabel instrument={ins} />
                  </div>
                </TableHead>
                {days.map((x) => {
                  const list = bookings
                    .filter((b) => b.resourceId === ins.id && b.date === x)
                    .sort((a, b) => a.start.localeCompare(b.start))

                  const weekend = isWeekend(x)

                  return (
                    <TableCell
                      key={x}
                      className={cn(
                        'h-9 min-w-[132px] whitespace-normal border-l p-1 align-top',
                        r === instruments.length - 1 && 'border-b-0',

                        x === today
                          ? 'bg-selection/40'
                          : x < today || weekend
                            ? 'bg-surface-muted'
                            : undefined,
                      )}
                    >
                      <ul className="m-0 flex list-none flex-col gap-1 p-0">
                        {list.map((b) => (
                          <li key={b.id}>
                            <Button
                              onClick={() => onSelect(b.id)}
                              title={t('projects.schedulePage.bookingTitle', {
                                start: b.start,
                                end: b.end,
                                who: b.mine
                                  ? t('projects.schedulePage.youLower')
                                  : (b.who ?? ''),
                                title: b.title,
                              })}
                              className={cn(
                                'h-auto w-full flex-col items-stretch gap-0 whitespace-normal rounded-sm px-1.5 py-1 text-left text-label leading-[16px] font-normal max-md:h-auto max-md:px-1.5',
                                b.mine
                                  ? 'border-border-strong bg-selection text-fg hover:bg-selection'
                                  : 'border-border bg-surface-muted text-fg-muted hover:bg-surface-muted hover:text-fg-muted',
                                x < today && 'opacity-70',
                              )}
                            >
                              <span className="num block text-caption text-fg-muted">
                                {b.start}–{b.end}
                              </span>
                              <span className="line-clamp-2 break-words font-medium">
                                {b.title}
                              </span>
                              <span className="block truncate text-caption text-fg-muted">
                                {b.mine
                                  ? t('projects.schedulePage.you')
                                  : b.who}
                              </span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
    </section>
  )
}

function PhoneDay({
  day,
  instruments,
  bookings,
  onSelect,
}: {
  day: string
  instruments: ScheduleInstrument[]
  bookings: ScheduleBooking[]
  onSelect: (id: string) => void
}) {
  const list = bookings
    .filter((b) => b.date === day)
    .sort((a, b) => a.start.localeCompare(b.start))

  return (
    <section
      aria-label={t('projects.schedulePage.bookingsOn', {
        day: formatLongDay(parse(day), UTC),
      })}
      className="-mx-4 md:hidden"
    >
      <div className="flex items-center gap-2 border-y border-border bg-surface-muted px-2 py-1.5">
        <div className="flex-1 text-center text-body font-medium">
          {formatLongDay(parse(day), UTC)}
        </div>
      </div>
      {list.length ? (
        <ul className="m-0 list-none p-0">
          {list.map((b) => {
            const instrument = instruments.find((i) => i.id === b.resourceId)

            return (
              <li
                key={b.id}
                className="grid min-h-14 grid-cols-[64px_1fr_auto] items-center gap-3 border-b border-border-subtle px-4 py-2.5"
              >
                <span className="num text-body">
                  {b.start}
                  <span className="block text-label text-fg-muted">
                    {b.end}
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block text-body font-medium">{b.title}</span>
                  {/* The instrument name gives way on a narrow screen; the
                      person's name stays on one line. */}
                  <span className="flex min-w-0 items-center gap-1.5 text-label text-fg-muted">
                    {instrument ? (
                      <InstrumentLabel instrument={instrument} />
                    ) : (
                      <span>—</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0 whitespace-nowrap">
                      {b.mine ? t('projects.schedulePage.youLower') : b.who}
                    </span>
                  </span>
                </span>
                <Button
                  size="sm"
                  onClick={() => onSelect(b.id)}
                  aria-label={t('projects.schedulePage.cancelOrView', {
                    title: b.title,
                  })}
                >
                  {/* The button opens the booking. For your own booking that
                      is usually to cancel it; for anyone else's it is to look
                      at it (the dialog still offers Cancel where the server
                      allows it). */}
                  {b.mine
                    ? t('common.actions.cancel')
                    : t('common.actions.view')}
                </Button>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="px-4 py-6 text-center" role="status">
          <div className="font-medium">
            {t('projects.schedulePage.noBookingsOn', {
              day: formatWeekday(parse(day), { ...UTC, long: true }),
            })}
          </div>
        </div>
      )}
    </section>
  )
}

function PartsDue({
  parts,
  today,
}: {
  parts: readonly DuePart[]
  today: string
}) {
  if (parts.length === 0) return null

  return (
    <section data-testid="schedule-parts">
      <div className="mb-1 flex items-baseline gap-2">
        <SectionHeading level="small" className="text-body">
          {t('projects.schedulePage.partsDue')}
        </SectionHeading>
        <span className="num text-body text-fg-muted">{parts.length}</span>
      </div>
      {parts.map((part, i) => (
        <div
          key={part.partId}
          className={cn(
            'grid grid-cols-[88px_1fr_auto] items-center gap-2 py-2 text-body',
            i < parts.length - 1 && 'border-b border-border-subtle',
          )}
        >
          <span className="num text-fg-muted">
            {formatDay(parse(part.dueOn), { ...UTC, weekday: true })}
          </span>
          <Link
            to="/experiments/$expId/notebook/$part"
            params={{ expId: part.recordId, part: String(part.number) }}
          >
            {partTitle(String(part.number), part.title)}
            <span className="text-fg-muted"> · {part.identifier}</span>
          </Link>
          <span
            className={
              part.status !== 'done' && part.dueOn < today
                ? 'text-danger-text'
                : 'text-fg-muted'
            }
          >
            {part.status === 'done'
              ? t('notebook.parts.stateDone')
              : part.dueOn < today
                ? t('notebook.parts.late')
                : part.status === 'now'
                  ? t('notebook.parts.stateNow')
                  : t('notebook.parts.stateLater')}
          </span>
        </div>
      ))}
    </section>
  )
}

function Materials({ materials }: { materials: BookingSample[] }) {
  if (materials.length === 0) return null

  return (
    <section>
      <div className="mb-1 flex items-baseline gap-2">
        <SectionHeading level="small" className="text-body">
          {t('projects.schedulePage.materials')}
        </SectionHeading>
        <span className="num text-body text-fg-muted">{materials.length}</span>
      </div>
      {materials.map((m, i) => (
        <div
          key={m.id}
          className={cn(
            'grid grid-cols-[76px_1fr_auto] items-center gap-2 py-2 text-body',
            i < materials.length - 1 && 'border-b border-border-subtle',
          )}
        >
          {m.sampleRecordId ? (
            <Link
              to="/samples/$sampleId"
              params={{ sampleId: m.sampleRecordId }}
              className="mono"
            >
              {m.identifier}
            </Link>
          ) : (
            <span className="mono text-fg-muted">{m.identifier}</span>
          )}
          <span>{m.title}</span>
          <span className="num text-fg-muted">{m.left}</span>
        </div>
      ))}
    </section>
  )
}
