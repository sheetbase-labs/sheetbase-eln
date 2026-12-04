import { z } from 'zod'

import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'

export const MAX_TIMER_SECONDS = 604_800

export interface StepTimerWire {
  id: string
  record_id: string
  block_id: string
  item_id: string | null
  label: string
  duration_seconds: number
  started_at: string
  ends_at: string
  server_now: string
}

export interface StepTimer {
  id: string
  recordId: string
  blockId: string

  itemId: string | null
  label: string
  durationSeconds: number

  endsAtMs: number

  clockOffsetMs: number
}

export const stepTimerQueryKeys = {
  all: ['step-timers'] as const,
}

export function toStepTimer(
  row: StepTimerWire,
  receivedAtMs: number = Date.now(),
): StepTimer {
  return {
    id: row.id,
    recordId: row.record_id,
    blockId: row.block_id,
    itemId: row.item_id ?? null,
    label: row.label,
    durationSeconds: row.duration_seconds,
    endsAtMs: Date.parse(row.ends_at),
    clockOffsetMs: Date.parse(row.server_now) - receivedAtMs,
  }
}

export async function fetchMyStepTimers(
  client: DataClient = notebookDataClient,
): Promise<StepTimer[]> {
  const rows = await client.list<StepTimerWire>(
    'my_step_timers',
    '?select=id,record_id,block_id,item_id,label,duration_seconds,started_at,ends_at,server_now&order=ends_at.asc',
  )

  const receivedAt = Date.now()

  return rows.map((row) => toStepTimer(row, receivedAt))
}

export function startStepTimer(
  blockId: string,
  seconds?: number,
  client: DataClient = notebookDataClient,
  itemId?: string,
): Promise<StepTimerWire> {
  const args = { p_block_id: blockId, p_seconds: seconds ?? null }

  if (!itemId) return client.rpc<StepTimerWire>('start_step_timer', args)

  return client.rpc<StepTimerWire>('start_step_timer', {
    ...args,
    p_item_id: itemId,
  })
}

export function endStepTimer(
  timerId: string,
  client: DataClient = notebookDataClient,
): Promise<void> {
  return client.rpc<void>('end_step_timer', { p_timer_id: timerId })
}

export function remainingMs(timer: StepTimer, nowMs: number): number {
  return Math.max(0, timer.endsAtMs - (nowMs + timer.clockOffsetMs))
}

export function isFinished(timer: StepTimer, nowMs: number): boolean {
  return remainingMs(timer, nowMs) === 0
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')

  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`
}

const STEP_DURATION = z.object({
  durationSeconds: z.number().int().min(1).max(MAX_TIMER_SECONDS),
})

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A step payload is stored JSON of no shape this module knows; STEP_DURATION above is the decode and only `durationSeconds` is read.
export function stepDurationSeconds(payload: unknown): number | null {
  const parsed = STEP_DURATION.safeParse(payload)

  return parsed.success ? parsed.data.durationSeconds : null
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const parts: string[] = []

  if (h) parts.push(t('notebook.stepTimers.length.hours', { count: h }))

  if (m) parts.push(t('notebook.stepTimers.length.minutes', { count: m }))

  if (s && !h) parts.push(t('notebook.stepTimers.length.seconds', { count: s }))

  return (
    parts.join(' ') || t('notebook.stepTimers.length.seconds', { count: 0 })
  )
}

export function finishedTimers(
  timers: readonly StepTimer[],
  nowMs: number,
): StepTimer[] {
  return timers.filter((timer) => isFinished(timer, nowMs))
}

export function nextEndInMs(
  timers: readonly StepTimer[],
  nowMs: number,
): number | null {
  let soonest: number | null = null

  for (const timer of timers) {
    const left = remainingMs(timer, nowMs)

    if (left > 0 && (soonest === null || left < soonest)) soonest = left
  }

  return soonest
}
