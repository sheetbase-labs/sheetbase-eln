import { useState } from 'react'
import { Link } from '@tanstack/react-router'

import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { Row, RowList } from '#/components/ui/row'
import { SectionHeading } from '#/components/ui/section-heading'
import {
  HOME_PLAN_DAYS,
  bookingsOn,
  dayInstant,
  homeIsoDay,
  minuteOfDay,
  placeBookings,
  shiftDay,
  tasksOn,
} from '#/lib/home-plan'
import type { FreeInstrument, HomeTask, PlacedBooking } from '#/lib/home-plan'
import type { CalendarBooking } from '#/lib/calendar'
import { formatRange, formatTime, formatWeekday } from '#/lib/format-date'
import { cn } from '#/lib/utils'
import { t } from '#/copy'
import { HomeTaskIcon } from './home-task-icon'

/** Pixels an hour takes on the day. */
const HOUR = 56

/** The working day, stretched when something is booked outside it. */
const OPENS = 8
const CLOSES = 18

const LATER_SHOWN = 8

const title = (task: HomeTask) =>
  [task.identifier, task.title].filter(Boolean).join(' ')

export interface DayBooking {
  mine: boolean
  /** The instrument or room, and who has it. */
  resource: string | null
  person: string | null
}

export function HomeDay({
  tasks,
  bookings,
  describe,
  freeNow,
  now,
  timeZone,
  children,
}: {
  tasks: readonly HomeTask[]
  bookings: readonly CalendarBooking[]
  describe: (booking: CalendarBooking) => DayBooking
  freeNow: readonly FreeInstrument[]
  now: Date
  timeZone: string
  /** Shown under the day: the widgets plugins add to Home. */
  children?: React.ReactNode
}) {
  const today = homeIsoDay(now, timeZone)
  const [day, setDay] = useState(today)
  const isToday = day === today

  const days = Array.from({ length: HOME_PLAN_DAYS }, (_, index) =>
    shiftDay(today, index),
  )

  const due = tasksOn(tasks, day, today)

  const later = isToday
    ? days.slice(1, 8).flatMap((next) => tasksOn(tasks, next, today))
    : []

  return (
    <div className="@container flex min-h-0 flex-1 flex-col overflow-auto max-md:pb-20">
      <div className="flex flex-col gap-4 px-4 py-4 md:px-6">
        <DayStrip
          days={days}
          day={day}
          today={today}
          onPick={setDay}
          booked={(next) => bookingsOn(bookings, next, timeZone).length}
          due={(next) => tasksOn(tasks, next, today).length}
        />
        <div className="grid gap-x-8 gap-y-5 @3xl:grid-cols-[minmax(0,1fr)_minmax(300px,400px)]">
          <DayBookings
            bookings={bookingsOn(bookings, day, timeZone)}
            describe={describe}
            day={day}
            nowMinute={isToday ? minuteOfDay(now, timeZone) : null}
            timeZone={timeZone}
          />
          <div className="flex min-w-0 flex-col gap-5 @max-3xl:contents">
            <TaskSection
              heading={t('projects.home.day.toDo')}
              tasks={due}
              empty={t('projects.home.day.nothingDue')}
              className="@max-3xl:order-first"
            />
            {later.length ? (
              <TaskSection
                heading={t('projects.home.day.nextDays')}
                tasks={later}
                limit={LATER_SHOWN}
              />
            ) : null}
            {isToday && freeNow.length ? (
              <FreeNow instruments={freeNow} />
            ) : null}
          </div>
        </div>
      </div>
      {children}
    </div>
  )
}

function DayStrip({
  days,
  day,
  today,
  onPick,
  booked,
  due,
}: {
  days: readonly string[]
  day: string
  today: string
  onPick: (day: string) => void
  booked: (day: string) => number
  due: (day: string) => number
}) {
  return (
    <div
      role="group"
      aria-label={t('projects.home.day.pick')}
      className="flex shrink-0 overflow-x-auto rounded-md border border-border max-md:-mx-4 max-md:rounded-none max-md:border-x-0"
    >
      {days.map((next) => {
        const date = dayInstant(next)
        const bookedCount = booked(next)
        const dueCount = due(next)

        return (
          <Button
            key={next}
            variant="quiet"
            aria-pressed={next === day}
            aria-label={t('projects.home.day.pickOne', {
              day: formatWeekday(date, { long: true, day: true }),
              bookings: bookedCount,
              tasks: dueCount,
            })}
            onClick={() => onPick(next)}
            className={cn(
              'h-auto min-w-[72px] flex-1 flex-col items-start gap-0 rounded-none border-r border-border-subtle px-2.5 py-1.5 last:border-r-0 max-md:h-auto',
              next === day && 'bg-selection hover:bg-selection',
            )}
          >
            <span className="text-caption font-normal text-fg-muted">
              {next === today
                ? t('projects.home.sections.today')
                : formatWeekday(date)}
            </span>
            <span className="num text-title font-semibold">
              {date.getUTCDate()}
            </span>
            <span className="num flex h-4 items-center gap-2 text-caption font-normal text-fg-muted">
              {bookedCount ? (
                <span className="flex items-center gap-0.5">
                  <Icon name="calendar" size={11} />
                  {bookedCount}
                </span>
              ) : null}
              {dueCount ? (
                <span className="flex items-center gap-0.5">
                  <Icon name="check" size={11} />
                  {dueCount}
                </span>
              ) : null}
            </span>
          </Button>
        )
      })}
    </div>
  )
}

function DayBookings({
  bookings,
  describe,
  day,
  nowMinute,
  timeZone,
}: {
  bookings: readonly CalendarBooking[]
  describe: (booking: CalendarBooking) => DayBooking
  day: string
  nowMinute: number | null
  timeZone: string
}) {
  const placed = placeBookings(bookings, day, timeZone)
  const allDay = bookings.filter((booking) => booking.allDay)

  const from = Math.min(OPENS, ...placed.map((b) => Math.floor(b.from / 60)))
  const to = Math.max(CLOSES, ...placed.map((b) => Math.ceil(b.to / 60)))
  const top = (minute: number) => (minute / 60 - from) * HOUR + 8

  return (
    <section
      aria-label={t('projects.home.day.booked')}
      className="flex min-w-0 flex-col gap-2"
    >
      <SectionHeading
        count={bookings.length || undefined}
        action={
          <Link to="/schedule" className="text-label">
            {t('projects.home.fullSchedule')}
          </Link>
        }
      >
        {t('projects.home.day.booked')}
      </SectionHeading>
      {allDay.length ? (
        <RowList className="-mx-2">
          {allDay.map((booking) => (
            <Row
              key={booking.id}
              to={bookingPath(booking)}
              leading={
                <span className="text-fg-muted">
                  <Icon name="calendar" size={14} />
                </span>
              }
              title={booking.title}
              meta={bookingMeta(
                t('projects.home.day.allDay'),
                describe(booking),
              )}
            />
          ))}
        </RowList>
      ) : null}
      <div className="relative" style={{ height: (to - from) * HOUR + 18 }}>
        {Array.from({ length: to - from + 1 }, (_, index) => (
          <div
            key={index}
            aria-hidden
            className="absolute inset-x-0 flex items-center gap-2"
            style={{ top: index * HOUR }}
          >
            <span className="num w-14 shrink-0 text-caption text-fg-muted">
              {formatTime(new Date(Date.UTC(2026, 0, 1, from + index)), {
                timeZone: 'UTC',
              })}
            </span>
            <span className="h-px flex-1 bg-border-subtle" />
          </div>
        ))}
        <div className="absolute inset-y-0 left-16 right-0">
          {/* Under the bookings, so it never runs through their text. */}
          {nowMinute !== null &&
          nowMinute >= from * 60 &&
          nowMinute <= to * 60 ? (
            <div
              aria-hidden
              data-day-now
              className="pointer-events-none absolute -left-2 right-0 h-0.5 bg-danger-text"
              style={{ top: top(nowMinute) - 1 }}
            >
              <span className="absolute -left-1 -top-1 size-2.5 rounded-full bg-danger-text" />
            </div>
          ) : null}
          {placed.map((item) => (
            <DayBookingBlock
              key={item.booking.id}
              item={item}
              described={describe(item.booking)}
              top={top(item.from)}
              height={top(item.to) - top(item.from)}
              timeZone={timeZone}
            />
          ))}
        </div>
      </div>
    </section>
  )
}

const bookingPath = (booking: CalendarBooking) =>
  booking.linkedExperimentRecordId
    ? `/records/${booking.linkedExperimentRecordId}`
    : '/schedule'

const bookingMeta = (when: string, described: DayBooking) =>
  [
    when,
    described.mine ? t('projects.home.day.you') : described.person,
    described.resource,
  ]
    .filter(Boolean)
    .join(' · ')

function DayBookingBlock({
  item,
  described,
  top,
  height,
  timeZone,
}: {
  item: PlacedBooking
  described: DayBooking
  top: number
  height: number
  timeZone: string
}) {
  const { booking, lane, lanes } = item

  const meta = bookingMeta(
    formatRange(booking.startsAt, booking.endsAt, {
      timesOnly: true,
      timeZone,
    }),
    described,
  )

  const roomy = height >= HOUR

  return (
    <Link
      to={bookingPath(booking)}
      title={`${booking.title} · ${meta}`}
      className={cn(
        'absolute flex overflow-hidden rounded-sm border px-2.5 text-fg no-underline hover:no-underline focus-visible:outline-2 focus-visible:outline-focus',
        roomy ? 'flex-col py-1.5' : 'items-center gap-2',
        described.mine
          ? 'border-border-strong bg-selection'
          : 'border-border bg-surface-muted',
      )}
      style={{
        top,
        height: Math.max(height - 3, 20),
        left: `calc(${(lane / lanes) * 100}% + ${lane ? 4 : 0}px)`,
        width: `calc(${100 / lanes}% - ${lane ? 4 : 0}px)`,
      }}
    >
      <span className="max-w-full shrink-0 truncate text-label font-medium">
        {booking.title}
      </span>
      <span className="num min-w-0 truncate text-caption text-fg-muted">
        {meta}
      </span>
    </Link>
  )
}

function TaskSection({
  heading,
  tasks,
  empty,
  limit,
  className,
}: {
  heading: string
  tasks: readonly HomeTask[]
  empty?: string
  limit?: number
  className?: string
}) {
  return (
    <section
      aria-label={heading}
      className={cn('flex min-w-0 flex-col gap-2', className)}
    >
      <SectionHeading count={tasks.length || undefined}>
        {heading}
      </SectionHeading>
      <RowList
        className="-mx-2"
        limit={limit}
        empty={<p className="m-0 text-label text-fg-muted">{empty}</p>}
      >
        {tasks.map((task) => (
          <Row
            key={task.key}
            to={task.to}
            leading={<HomeTaskIcon kind={task.kind} />}
            title={
              task.kind === 'review'
                ? t('projects.home.day.review', { title: title(task) })
                : task.kind === 'experiment'
                  ? t('projects.home.day.finish', { title: title(task) })
                  : title(task)
            }
            meta={
              <span className={cn(task.late && 'text-danger-text')}>
                {task.meta}
              </span>
            }
            detail={title(task)}
          />
        ))}
      </RowList>
    </section>
  )
}

function FreeNow({ instruments }: { instruments: readonly FreeInstrument[] }) {
  const heading = t('projects.home.free.title')

  return (
    <section aria-label={heading} className="flex min-w-0 flex-col gap-2">
      <SectionHeading
        action={
          <Link to="/schedule" search={{ new: true }} className="text-label">
            {t('projects.home.free.book')}
          </Link>
        }
      >
        {heading}
      </SectionHeading>
      <RowList className="-mx-2">
        {instruments.map((instrument) => (
          <Row
            key={instrument.id}
            to={`/instruments/${instrument.id}`}
            title={[instrument.displayId, instrument.name]
              .filter(Boolean)
              .join(' ')}
            meta={instrument.label}
          />
        ))}
      </RowList>
    </section>
  )
}
