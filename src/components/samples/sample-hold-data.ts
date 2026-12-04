import { z } from 'zod'

import { now as clockNow } from '#/lib/clock'
import type { RecordWire } from '#/lib/notebook-data'
import { formatDate, formatDay } from '#/lib/format-date'

const DAY_MS = 86_400_000

export interface HoldMeterRecord {
  createdAt: string
  properties?: RecordWire['properties']
  customFields?: RecordWire['custom_fields']
}

export interface SampleHoldState {
  expiry: Date
  condition: string | null
  totalDays: number
  daysUsed: number
  daysLeft: number
  daysAgo: number
  percentUsed: number
  expired: boolean
}

function readString(record: HoldMeterRecord, key: string): string | null {
  for (const source of [record.properties, record.customFields]) {
    const value = z.string().safeParse(source?.[key])

    if (value.success && value.data.trim() !== '') return value.data.trim()
  }

  return null
}

function readNumber(record: HoldMeterRecord, key: string): number | null {
  for (const source of [record.properties, record.customFields]) {
    const value = source?.[key]

    if (value === null || value === undefined || value === '') continue
    const n = Number(value)

    if (Number.isFinite(n)) return n
  }

  return null
}

function resolveHold(
  record: HoldMeterRecord,
): { start: Date; expiry: Date; condition: string | null } | null {
  const untilIso = readString(record, 'holdUntil')
  const durationDays = readNumber(record, 'holdDurationDays')
  const startedIso = readString(record, 'holdStartedAt')
  const expiryIso = readString(record, 'expiryDate')

  const start = new Date(startedIso ?? record.createdAt)

  if (Number.isNaN(start.getTime())) return null

  let expiry: Date | null = null

  if (untilIso) expiry = new Date(untilIso)
  else if (durationDays != null)
    expiry = new Date(start.getTime() + durationDays * DAY_MS)
  else if (expiryIso) expiry = new Date(expiryIso)

  if (!expiry || Number.isNaN(expiry.getTime())) return null

  return { start, expiry, condition: readString(record, 'holdCondition') }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function computeSampleHold(
  record: HoldMeterRecord,
  now: Date = clockNow(),
): SampleHoldState | null {
  const resolved = resolveHold(record)

  if (!resolved) return null
  const { start, expiry, condition } = resolved

  const nowMs = now.getTime()
  const expiryMs = expiry.getTime()
  const windowMs = expiryMs - start.getTime()
  const expired = nowMs >= expiryMs

  const totalDays =
    windowMs > 0 ? Math.max(1, Math.round(windowMs / DAY_MS)) : 1

  const daysUsed = expired
    ? totalDays
    : clamp(Math.floor((nowMs - start.getTime()) / DAY_MS), 0, totalDays)

  const daysLeft = expired
    ? 0
    : Math.max(0, Math.ceil((expiryMs - nowMs) / DAY_MS))

  const daysAgo = expired
    ? Math.max(0, Math.floor((nowMs - expiryMs) / DAY_MS))
    : 0

  const percentUsed =
    windowMs > 0
      ? clamp(Math.round(((nowMs - start.getTime()) / windowMs) * 100), 0, 100)
      : expired
        ? 100
        : 0

  return {
    expiry,
    condition,
    totalDays,
    daysUsed,
    daysLeft,
    daysAgo,
    percentUsed,
    expired,
  }
}

export function formatHoldDate(date: Date): string {
  return formatDate(date, { timeZone: 'UTC' })
}

export function formatHoldDateShort(date: Date): string {
  return formatDay(date, { timeZone: 'UTC' })
}
