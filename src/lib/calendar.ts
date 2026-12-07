import type { JSONType } from 'zod'

import type { DataClient } from './data-client'
import { DataClientError } from './data-client'
import { dateTimeFormat } from './intl-cache'

type CalendarResourceMetadata = { [key: string]: JSONType }

export type CalendarResourceType = 'instrument' | 'room' | 'equipment'

export type CalendarResourceStatus = 'active' | 'inactive'

export type CalendarBookingStatus = 'tentative' | 'confirmed' | 'cancelled'

export type CalendarParticipantRole = 'owner' | 'participant'

export type CalendarView = 'day' | 'week' | 'month'

export interface CalendarResourceWire {
  id: string
  workspace_id: string
  project_id: string | null
  name: string
  code: string
  resource_type: CalendarResourceType
  location: string | null
  capacity: number
  timezone: string
  status: CalendarResourceStatus
  metadata: CalendarResourceMetadata
  created_at: string
  updated_at: string
  created_by_user_id: string | null
  updated_by_user_id: string | null
}

export interface CalendarInstrumentWire {
  id: string
  display_id: string | null
  name: string
  location: string | null
  retired_at: string | null
  out_of_service_at?: string | null
}

export interface CalendarBookingWire {
  id: string
  workspace_id: string
  resource_id: string
  project_id: string | null
  title: string
  status: CalendarBookingStatus
  all_day: boolean
  starts_at: string
  ends_at: string
  timezone: string
  location: string | null
  color: string | null
  notes: string | null
  linked_experiment_record_id: string | null
  linked_experiment_identifier: string | null
  linked_experiment_title: string | null
  metadata_version: number
  cancelled_at: string | null
  created_at: string
  updated_at: string
  created_by_user_id: string | null
  updated_by_user_id: string | null
}

export interface CalendarBookingParticipantWire {
  id: string
  workspace_id: string
  booking_id: string
  user_id: string | null
  display_name: string | null
  role: CalendarParticipantRole
  created_at: string
}

export interface CalendarBookingSampleWire {
  id: string
  workspace_id: string
  booking_id: string
  sample_record_id: string | null
  sample_identifier: string | null
  sample_title: string | null
  quantity_value: string | null
  quantity_unit: string | null
  created_at: string
}

export interface CalendarResource {
  id: string
  workspaceId: string
  projectId: string | null
  name: string
  code: string
  resourceType: CalendarResourceType
  location: string | null
  capacity: number
  timezone: string
  status: CalendarResourceStatus
  metadata: CalendarResourceMetadata
  createdAt: string
  updatedAt: string
}

export interface CalendarInstrument {
  id: string
  displayId: string | null
  name: string
  location: string | null
  retiredAt: string | null
  outOfService: boolean
}

export interface CalendarBookingParticipant {
  id: string
  bookingId: string
  userId: string | null
  displayName: string | null
  role: CalendarParticipantRole
  createdAt: string
}

export interface CalendarBookingSample {
  id: string
  bookingId: string
  sampleRecordId: string | null
  sampleIdentifier: string | null
  sampleTitle: string | null
  quantityValue: number | null
  quantityUnit: string | null
  createdAt: string
}

export interface CalendarBooking {
  id: string
  workspaceId: string
  resourceId: string
  projectId: string | null
  title: string
  status: CalendarBookingStatus
  allDay: boolean
  startsAt: string
  endsAt: string
  timezone: string
  location: string | null
  color: string | null
  notes: string | null
  linkedExperimentRecordId: string | null
  linkedExperimentIdentifier: string | null
  linkedExperimentTitle: string | null
  metadataVersion: number
  cancelledAt: string | null
  createdAt: string
  updatedAt: string
  participants: CalendarBookingParticipant[]
  samples: CalendarBookingSample[]
}

export interface CalendarBookingInput {
  resourceId: string
  title: string
  startsAt: string
  endsAt: string
  timezone?: string
  status?: 'tentative' | 'confirmed'
  allDay?: boolean
  location?: string | null
  color?: string | null
  notes?: string | null
  projectId?: string | null
  linkedExperimentRecordId?: string | null
  participants?: Array<{
    userId?: string | null
    displayName?: string | null
    role?: CalendarParticipantRole
  }>
  samples?: Array<{
    sampleRecordId?: string | null
    sampleIdentifier?: string | null
    sampleTitle?: string | null
    quantityValue?: number | null
    quantityUnit?: string | null
  }>
}

export function toCalendarResource(
  wire: CalendarResourceWire,
): CalendarResource {
  return {
    id: wire.id,
    workspaceId: wire.workspace_id,
    projectId: wire.project_id,
    name: wire.name,
    code: wire.code,
    resourceType: wire.resource_type,
    location: wire.location,
    capacity: wire.capacity,
    timezone: wire.timezone,
    status: wire.status,
    metadata: wire.metadata,
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
  }
}

export function toCalendarInstrument(
  wire: CalendarInstrumentWire,
): CalendarInstrument {
  return {
    id: wire.id,
    displayId: wire.display_id,
    name: wire.name,
    location: wire.location,
    retiredAt: wire.retired_at,
    outOfService: Boolean(wire.out_of_service_at),
  }
}

export function toCalendarParticipant(
  wire: CalendarBookingParticipantWire,
): CalendarBookingParticipant {
  return {
    id: wire.id,
    bookingId: wire.booking_id,
    userId: wire.user_id,
    displayName: wire.display_name,
    role: wire.role,
    createdAt: wire.created_at,
  }
}

export function toCalendarSample(
  wire: CalendarBookingSampleWire,
): CalendarBookingSample {
  return {
    id: wire.id,
    bookingId: wire.booking_id,
    sampleRecordId: wire.sample_record_id,
    sampleIdentifier: wire.sample_identifier,
    sampleTitle: wire.sample_title,
    quantityValue:
      wire.quantity_value == null ? null : Number(wire.quantity_value),
    quantityUnit: wire.quantity_unit,
    createdAt: wire.created_at,
  }
}

export function toCalendarBooking(
  booking: CalendarBookingWire,
  participants: CalendarBookingParticipantWire[] = [],
  samples: CalendarBookingSampleWire[] = [],
): CalendarBooking {
  return {
    id: booking.id,
    workspaceId: booking.workspace_id,
    resourceId: booking.resource_id,
    projectId: booking.project_id,
    title: booking.title,
    status: booking.status,
    allDay: booking.all_day,
    startsAt: booking.starts_at,
    endsAt: booking.ends_at,
    timezone: booking.timezone,
    location: booking.location,
    color: booking.color,
    notes: booking.notes,
    linkedExperimentRecordId: booking.linked_experiment_record_id,
    linkedExperimentIdentifier: booking.linked_experiment_identifier,
    linkedExperimentTitle: booking.linked_experiment_title,
    metadataVersion: booking.metadata_version,
    cancelledAt: booking.cancelled_at,
    createdAt: booking.created_at,
    updatedAt: booking.updated_at,
    participants: participants.map(toCalendarParticipant),
    samples: samples.map(toCalendarSample),
  }
}

export const calendarQueryKeys = {
  resources: (workspaceId: string) =>
    ['ops-004', 'resources', workspaceId] as const,
  bookings: (workspaceId: string, start: string, end: string) =>
    ['ops-004', 'bookings', workspaceId, start, end] as const,
  bookingDetail: (bookingId: string) =>
    ['ops-004', 'booking-detail', bookingId] as const,
  participants: (bookingId: string) =>
    ['ops-004', 'participants', bookingId] as const,
  samples: (bookingId: string) => ['ops-004', 'samples', bookingId] as const,
}

export async function fetchCalendarResources(
  client: DataClient,
  workspaceId: string,
): Promise<CalendarResource[]> {
  const rows = await client.list<CalendarResourceWire>(
    'calendar_resources',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}&order=name`,
  )

  return rows.map(toCalendarResource)
}

export async function fetchCalendarInstruments(
  client: DataClient,
  workspaceId: string,
): Promise<CalendarInstrument[]> {
  const rows = await client.list<CalendarInstrumentWire>(
    'instruments',
    `?select=id,display_id,name,location,retired_at,out_of_service_at` +
      `&workspace_id=eq.${encodeURIComponent(workspaceId)}` +
      `&order=position.asc,name.asc`,
  )

  return rows.map(toCalendarInstrument)
}

export async function fetchCalendarBookings(
  client: DataClient,
  workspaceId: string,
  start: string,
  end: string,
): Promise<CalendarBookingWire[]> {
  return client.list<CalendarBookingWire>(
    'calendar_bookings',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}` +
      `&or=(starts_at.lte.${encodeURIComponent(end)},ends_at.gte.${encodeURIComponent(start)})` +
      `&order=starts_at.asc`,
  )
}

export async function fetchExperimentBookings(
  client: DataClient,
  experimentRecordId: string,
): Promise<CalendarBookingWire[]> {
  return client.list<CalendarBookingWire>(
    'calendar_bookings',
    `?linked_experiment_record_id=eq.${encodeURIComponent(experimentRecordId)}` +
      `&cancelled_at=is.null&order=starts_at.asc`,
  )
}

export async function fetchBookingParticipants(
  client: DataClient,
  bookingId: string,
): Promise<CalendarBookingParticipant[]> {
  const rows = await client.list<CalendarBookingParticipantWire>(
    'calendar_booking_participants',
    `?booking_id=eq.${encodeURIComponent(bookingId)}&order=role,created_at`,
  )

  return rows.map(toCalendarParticipant)
}

export async function fetchBookingSamples(
  client: DataClient,
  bookingId: string,
): Promise<CalendarBookingSample[]> {
  const rows = await client.list<CalendarBookingSampleWire>(
    'calendar_booking_samples',
    `?booking_id=eq.${encodeURIComponent(bookingId)}&order=created_at`,
  )

  return rows.map(toCalendarSample)
}

export async function createCalendarResource(
  client: DataClient,
  input: {
    workspaceId: string
    name: string
    code: string
    resourceType?: Exclude<CalendarResourceType, 'instrument'>
    location?: string | null
    capacity?: number
    timezone?: string
    projectId?: string | null
    metadata?: CalendarResourceMetadata
  },
): Promise<CalendarResource> {
  const wire = await client.rpc<CalendarResourceWire>(
    'create_calendar_resource',
    {
      p_workspace_id: input.workspaceId,
      p_name: input.name,
      p_code: input.code,
      p_resource_type: input.resourceType ?? 'equipment',
      p_location: input.location ?? null,
      p_capacity: input.capacity ?? 1,
      p_timezone: input.timezone ?? 'UTC',
      p_project_id: input.projectId ?? null,
      p_metadata: input.metadata ?? {},
    },
  )

  return toCalendarResource(wire)
}

function serializeParticipants(
  participants: CalendarBookingInput['participants'] = [],
) {
  return participants.map((p) => ({
    userId: p.userId ?? null,
    displayName: p.displayName ?? null,
    role: p.role ?? 'participant',
  }))
}

function serializeSamples(samples: CalendarBookingInput['samples'] = []) {
  return samples.map((s) => ({
    sampleRecordId: s.sampleRecordId ?? null,
    sampleIdentifier: s.sampleIdentifier ?? null,
    sampleTitle: s.sampleTitle ?? null,
    quantityValue: s.quantityValue == null ? null : String(s.quantityValue),
    quantityUnit: s.quantityUnit ?? null,
  }))
}

export async function createBooking(
  client: DataClient,
  workspaceId: string,
  input: CalendarBookingInput,
): Promise<CalendarBookingWire> {
  return client.rpc('create_booking', {
    p_workspace_id: workspaceId,
    p_resource_id: input.resourceId,
    p_title: input.title,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_timezone: input.timezone ?? 'UTC',
    p_status: input.status ?? 'tentative',
    p_all_day: input.allDay ?? false,
    p_location: input.location ?? null,
    p_color: input.color ?? null,
    p_notes: input.notes ?? null,
    p_project_id: input.projectId ?? null,
    p_linked_experiment_record_id: input.linkedExperimentRecordId ?? null,
    p_participants: serializeParticipants(input.participants),
    p_samples: serializeSamples(input.samples),
  })
}

export async function editBooking(
  client: DataClient,
  input: {
    bookingId: string
    title?: string
    startsAt?: string
    endsAt?: string
    timezone?: string
    status?: CalendarBookingStatus
    allDay?: boolean
    location?: string | null
    color?: string | null
    notes?: string | null
    projectId?: string | null
    linkedExperimentRecordId?: string | null
    participants?: CalendarBookingInput['participants']
    samples?: CalendarBookingInput['samples']
    expectedMetadataVersion?: number
  },
): Promise<CalendarBookingWire> {
  return client.rpc('edit_booking', {
    p_booking_id: input.bookingId,
    p_title: input.title ?? null,
    p_starts_at: input.startsAt ?? null,
    p_ends_at: input.endsAt ?? null,
    p_timezone: input.timezone ?? null,
    p_status: input.status ?? null,
    p_all_day: input.allDay ?? null,
    p_location: input.location ?? null,
    p_color: input.color ?? null,
    p_notes: input.notes ?? null,
    p_project_id: input.projectId ?? null,
    p_linked_experiment_record_id: input.linkedExperimentRecordId ?? null,
    p_participants: input.participants
      ? serializeParticipants(input.participants)
      : null,
    p_samples: input.samples ? serializeSamples(input.samples) : null,
    p_expected_metadata_version: input.expectedMetadataVersion ?? null,
  })
}

export async function duplicateBooking(
  client: DataClient,
  input: {
    bookingId: string
    startsAt: string
    endsAt: string
    title?: string
  },
): Promise<CalendarBookingWire> {
  return client.rpc('duplicate_booking', {
    p_booking_id: input.bookingId,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_title: input.title ?? null,
  })
}

export async function cancelBooking(
  client: DataClient,
  input: { bookingId: string; expectedMetadataVersion?: number },
): Promise<CalendarBookingWire> {
  return client.rpc('cancel_booking', {
    p_booking_id: input.bookingId,
    p_expected_metadata_version: input.expectedMetadataVersion ?? null,
  })
}

export function describeCalendarError(cause: unknown): string {
  if (!(cause instanceof DataClientError))
    return 'Could not complete the calendar operation. Try again.'

  const messages = new Map<string, string>([
    [
      'SB001',
      'This booking was edited by someone else. Refresh and try again.',
    ],
    ['SB005', 'The booking input is invalid. Check the details and try again.'],
    ['SB009', 'The linked record is not the expected type.'],
    ['SB016', 'The selected item belongs to a different workspace.'],
    [
      'SB115',
      'You are not qualified to book this instrument. A workspace owner can grant a qualification on the instrument record.',
    ],
    [
      'SB116',
      'This instrument’s calibration is overdue. Record a new calibration on the instrument record before booking.',
    ],
    [
      'SB135',
      'This instrument is out of service, so it can’t be booked right now. Check the instrument record for when it should be back.',
    ],
    ['SB020', 'This time overlaps with an existing booking for that resource.'],
    ['SB021', 'The resource was not found in this workspace.'],
    ['SB022', 'The booking was not found in this workspace.'],
    ['SB023', 'The end time must be after the start time.'],
    ['SB024', 'This booking is already cancelled.'],
    ['42501', 'You do not have access to this calendar.'],
  ])

  return messages.get(cause.code) ?? cause.message
}

function datePartNumber(
  parts: readonly Intl.DateTimeFormatPart[],
  type: string,
): number {
  const part = parts.find((candidate) => candidate.type === type)

  if (part === undefined) {
    throw new Error(`The formatter gave no ${type} for a date.`)
  }

  return Number(part.value)
}

export function startOfDayInZone(date: Date, timeZone: string): Date {
  const parts = dateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)

  const y = datePartNumber(parts, 'year')
  const m = datePartNumber(parts, 'month')
  const d = datePartNumber(parts, 'day')

  const wallMidnight = new Date(Date.UTC(y, m - 1, d, 0, 0, 0))
  const offsetMs = wallClockOffsetMs(wallMidnight, timeZone)

  return new Date(wallMidnight.getTime() - offsetMs)
}

function wallClockOffsetMs(instant: Date, timeZone: string): number {
  const utcParts = dateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant)

  const get = (t: string) => datePartNumber(utcParts, t)

  const wallMs = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') === 24 ? 0 : get('hour'),
    get('minute'),
    get('second'),
  )

  return wallMs - instant.getTime()
}

export function startOfWeekInZone(date: Date, timeZone: string): Date {
  const start = startOfDayInZone(date, timeZone)
  const day = start.getUTCDay()
  const diff = (day + 6) % 7

  return new Date(start.getTime() - diff * 86_400_000)
}

export function startOfMonthInZone(date: Date, timeZone: string): Date {
  const start = startOfDayInZone(date, timeZone)

  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000)
}

export function addMonths(date: Date, months: number): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1),
  )
}

export function viewRange(view: CalendarView, cursor: Date, timeZone: string) {
  if (view === 'day') {
    const start = startOfDayInZone(cursor, timeZone)

    return { start, end: addDays(start, 1) }
  }

  if (view === 'week') {
    const start = startOfWeekInZone(cursor, timeZone)

    return { start, end: addDays(start, 7) }
  }

  const start = startOfMonthInZone(cursor, timeZone)

  return { start, end: addMonths(start, 1) }
}

export const WEEKDAY_LABELS = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
] as const

export function formatTimeInZone(instant: Date, timeZone: string): string {
  return dateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(instant)
}

export function formatDateInZone(instant: Date, timeZone: string): string {
  return dateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: 'short',
  }).format(instant)
}

export function formatLongDateInZone(instant: Date, timeZone: string): string {
  return dateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(instant)
}

export function isSameDayInZone(a: Date, b: Date, timeZone: string): boolean {
  const fmt = dateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

  return fmt.format(a) === fmt.format(b)
}

export function dstGapHours(
  startIso: string,
  endIso: string,
  timeZone: string,
): number {
  const start = new Date(startIso)
  const end = new Date(endIso)
  const elapsedH = (end.getTime() - start.getTime()) / 3_600_000
  const startWall = wallHourOnSameDay(start, timeZone)
  const endWall = wallHourOnSameDay(end, timeZone)

  if (startWall == null || endWall == null) return 0
  const wallSpan = endWall - startWall

  return Math.round(elapsedH - wallSpan)
}

function wallHourOnSameDay(instant: Date, timeZone: string): number | null {
  const parts = dateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    day: '2-digit',
  }).formatToParts(instant)

  const hour = datePartNumber(parts, 'hour')

  return hour === 24 ? 0 : hour
}

export const BOOKING_COLOR_TOKENS = {
  blue: 'bg-selection text-info border-info',
  green: 'bg-success-wash text-success-text border-success',
  purple: 'bg-review-wash text-review border-review',
  orange: 'bg-warning-wash text-warning-text border-warning-border',
} satisfies Record<string, string>

export const BOOKING_COLOR_OPTIONS = Object.keys(BOOKING_COLOR_TOKENS)

export async function updateCalendarResource(
  client: DataClient,
  input: {
    resourceId: string
    name: string
    code: string
    resourceType: Exclude<CalendarResourceType, 'instrument'>
    location: string
    capacity: number
  },
): Promise<CalendarResource> {
  const wire = await client.rpc<CalendarResourceWire>(
    'update_calendar_resource',
    {
      p_resource_id: input.resourceId,
      p_name: input.name,
      p_code: input.code,
      p_resource_type: input.resourceType,
      p_location: input.location,
      p_capacity: input.capacity,
      p_timezone: null,
    },
  )

  return toCalendarResource(wire)
}

export async function setCalendarResourceArchived(
  client: DataClient,
  resourceId: string,
  archived: boolean,
): Promise<CalendarResource> {
  const wire = await client.rpc<CalendarResourceWire>(
    'set_calendar_resource_archived',
    { p_resource_id: resourceId, p_archived: archived },
  )

  return toCalendarResource(wire)
}
