import { useQuery } from '@tanstack/react-query'
import { clockOption } from '#/lib/display-clock'

import {
  createBooking,
  fetchBookingSamples,
  fetchCalendarBookings,
  fetchCalendarInstruments,
  fetchCalendarResources,
} from '#/lib/calendar'
import { notebookDataClient } from '#/lib/notebook-data'
import type { CalendarBookingSample, CalendarBookingWire } from '#/lib/calendar'
import type { DataClient } from '#/lib/data-client'
import { listByIds } from '#/lib/chunk-ids'
import { getDisplayTimeZone } from '#/lib/display-time-zone'
import { dateTimeFormat } from '#/lib/intl-cache'

export interface ScheduleInstrument {
  id: string
  displayId: string | null
  name: string

  outOfService?: boolean

  space?: boolean
}

export interface ScheduleBooking {
  id: string
  resourceId: string
  title: string

  date: string

  start: string
  end: string
  timezone: string
  createdByUserId: string | null
  notes?: string | null

  metadataVersion?: number

  experiment?: { id: string; identifier: string | null; title: string | null }

  mine?: boolean

  who?: string
}

const dayFmt = (timeZone: string) =>
  dateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

const timeFmt = (timeZone: string) =>
  dateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    ...clockOption(),
  })

export function toScheduleBooking(wire: CalendarBookingWire): ScheduleBooking {
  const tz = getDisplayTimeZone() ?? (wire.timezone || 'UTC')

  const booking: ScheduleBooking = {
    id: wire.id,
    resourceId: wire.resource_id,
    title: wire.title,
    date: dayFmt(tz).format(new Date(wire.starts_at)),
    start: timeFmt(tz).format(new Date(wire.starts_at)),
    end: timeFmt(tz).format(new Date(wire.ends_at)),
    timezone: tz,
    createdByUserId: wire.created_by_user_id,
    notes: wire.notes,
    metadataVersion: wire.metadata_version,
  }

  if (!wire.linked_experiment_record_id) return booking

  return {
    ...booking,
    experiment: {
      id: wire.linked_experiment_record_id,
      identifier: wire.linked_experiment_identifier,
      title: wire.linked_experiment_title,
    },
  }
}

export const scheduleQueryKeys = {
  instruments: (workspaceId: string) =>
    ['schedule', 'instruments', workspaceId] as const,
  bookings: (workspaceId: string, from: string, to: string) =>
    [
      'schedule',
      'bookings',
      workspaceId,
      from,
      to,

      getDisplayTimeZone() ?? null,
    ] as const,
}

export function useScheduleInstruments(
  workspaceId: string | undefined,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: scheduleQueryKeys.instruments(workspaceId ?? 'none'),
    queryFn: async (): Promise<ScheduleInstrument[]> => {
      const [instruments, resources] = await Promise.all([
        fetchCalendarInstruments(client, workspaceId!),
        fetchCalendarResources(client, workspaceId!),
      ])

      const spaces = resources.flatMap((r) =>
        r.resourceType !== 'instrument' && r.status === 'active'
          ? [{ id: r.id, displayId: r.code, name: r.name, space: true }]
          : [],
      )

      return [
        ...instruments
          .filter((i) => i.retiredAt === null)
          .map((i) => ({
            id: i.id,
            displayId: i.displayId,
            name: i.name,
            outOfService: i.outOfService,
          })),
        ...spaces,
      ]
    },
    enabled: Boolean(workspaceId),
  })
}

export function useRangeBookings(
  workspaceId: string | undefined,
  from: string,
  to: string,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: scheduleQueryKeys.bookings(workspaceId ?? 'none', from, to),
    queryFn: async (): Promise<ScheduleBooking[]> => {
      const rows = await fetchCalendarBookings(client, workspaceId!, from, to)

      return rows
        .filter((b) => !b.cancelled_at)
        .map(toScheduleBooking)
        .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    },
    enabled: Boolean(workspaceId),
  })
}

export interface BookingSample {
  id: string
  bookingId: string
  sampleRecordId: string | null
  identifier: string
  title: string
  left: string
}

export function useBookingSamples(
  bookingIds: string[],
  client: DataClient = notebookDataClient,
) {
  const key = bookingIds.join(',')

  return useQuery({
    queryKey: ['schedule', 'booking-samples', key],
    enabled: bookingIds.length > 0,
    queryFn: async (): Promise<BookingSample[]> => {
      const lists = await Promise.all(
        bookingIds.map((id) => fetchBookingSamples(client, id)),
      )

      return lists
        .flat()
        .filter((s: CalendarBookingSample) => Boolean(s.sampleIdentifier))
        .map((s) => ({
          id: s.id,
          bookingId: s.bookingId,
          sampleRecordId: s.sampleRecordId,
          identifier: s.sampleIdentifier ?? '—',
          title: s.sampleTitle ?? '—',
          left:
            s.quantityValue == null
              ? '—'
              : `${s.quantityValue}${s.quantityUnit ? ` ${s.quantityUnit}` : ''}`,
        }))
    },
    staleTime: 30_000,
  })
}

export interface BookInstrumentInput {
  workspaceId: string
  resourceId: string
  title: string
  startsAt: string
  endsAt: string
  timezone: string

  linkedExperimentRecordId?: string | null
  projectId?: string | null

  samples?: { id: string; identifier: string; title: string }[]
  notes?: string
}

export async function bookInstrument(
  input: BookInstrumentInput,
): Promise<ScheduleBooking> {
  const wire = await createBooking(notebookDataClient, input.workspaceId, {
    resourceId: input.resourceId,
    title: input.title,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    timezone: input.timezone,
    status: 'tentative',
    linkedExperimentRecordId: input.linkedExperimentRecordId ?? null,
    projectId: input.projectId ?? null,
    notes: input.notes ?? null,
    samples: input.samples?.map((sample) => ({
      sampleRecordId: sample.id,
      sampleIdentifier: sample.identifier,
      sampleTitle: sample.title,
    })),
  })

  return toScheduleBooking(wire)
}

export interface BookableSample {
  id: string
  identifier: string
  title: string
}

export async function fetchExperimentSamples(
  client: DataClient,
  experimentId: string,
): Promise<BookableSample[]> {
  const links = await client.list<{
    target_record_id: string | null
    target_identifier: string | null
  }>(
    'record_links',
    `?source_record_id=eq.${encodeURIComponent(experimentId)}&link_type=eq.sample&select=target_record_id,target_identifier`,
  )

  const ids = [
    ...new Set(
      links.flatMap((link) =>
        link.target_record_id ? [link.target_record_id] : [],
      ),
    ),
  ]

  if (ids.length === 0) return []

  const rows = await listByIds(ids, (inList) =>
    client.list<{
      id: string
      identifier: string
      title: string
    }>(
      'records',
      `?id=in.(${inList})&kind=eq.sample&deleted_at=is.null&select=id,identifier,title&order=identifier_sort.asc`,
    ),
  )

  return rows.sort((a, b) => a.identifier.localeCompare(b.identifier))
}

export function useExperimentSamples(
  experimentId: string | undefined,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['schedule', 'experiment-samples', experimentId ?? 'none'],
    enabled: Boolean(experimentId),
    queryFn: () => fetchExperimentSamples(client, experimentId!),
    staleTime: 30_000,
  })
}
