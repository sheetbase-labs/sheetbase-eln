import { z } from 'zod'

import { PooledClient } from '#/db/pool.server'
import type { QueryResultRow } from 'pg'

import { now as clockNow } from './clock'
import { env } from '#/env.server'
import { logger } from './logger'
import type { LogFields } from './logger'
import { createBackgroundSweep } from './background-sweep.server'

export const SAMPLE_HOLD_INTERVAL_MS = 6 * 60 * 60 * 1000

export const SAMPLE_HOLD_BATCH_LIMIT = 100

const DAY_MS = 86_400_000

type RecordProperties = { [key: string]: z.core.util.JSONType }

export interface HoldLimitSample {
  createdAt: string
  properties?: RecordProperties | null
}

export interface ParsedHoldLimit {
  condition: string | null

  startedAt: string | null
  durationDays: number | null

  until: string | null
  allowedUseExperimentIds: string[]
}

const nonEmptyText = z.string().trim().min(1)

const textOrNull = nonEmptyText.nullable().catch(null)

const durationDays = z
  .union([z.number(), z.string().trim().min(1), z.boolean()])
  .transform(Number)
  .pipe(z.number().finite())
  .nullable()
  .catch(null)

const experimentIds = z
  .array(nonEmptyText.catch(''))
  .catch([])
  .transform((ids) => ids.filter((id) => id !== ''))

export function parseHoldLimit(
  properties: RecordProperties | null | undefined,
): ParsedHoldLimit {
  const props = properties ?? {}

  return {
    condition: textOrNull.parse(props.holdCondition),
    startedAt: textOrNull.parse(props.holdStartedAt),
    durationDays: durationDays.parse(props.holdDurationDays),
    until: textOrNull.parse(props.holdUntil),
    allowedUseExperimentIds: experimentIds.parse(props.allowedUseExperimentIds),
  }
}

function toDate(value: string | null): Date | null {
  if (!value) return null
  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

export function effectiveHoldDeadline(sample: HoldLimitSample): Date | null {
  const hold = parseHoldLimit(sample.properties)

  if (hold.until) return toDate(hold.until)

  if (hold.durationDays == null) return null

  const start =
    toDate(hold.startedAt) ?? toDate(sample.createdAt) ?? new Date(NaN)

  if (Number.isNaN(start.getTime())) return null

  return new Date(start.getTime() + hold.durationDays * DAY_MS)
}

export function isHoldExceeded(
  sample: HoldLimitSample,
  now: Date = clockNow(),
): boolean {
  const deadline = effectiveHoldDeadline(sample)

  return deadline != null && deadline.getTime() <= now.getTime()
}

interface QueryResult<T extends QueryResultRow> {
  rows: T[]
}

export interface HoldConnection {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<QueryResult<T>>
  end: () => Promise<void>
}

export interface SampleHoldDeps {
  connect: () => Promise<HoldConnection>
}

interface SweepRow extends QueryResultRow {
  result: {
    exceededCount: number
    exceeded: Array<{ recordId: string; workspaceId: string; deadline: string }>
  }
}

export interface HoldLog {
  info: (message: string, fields: LogFields) => void
  warn: (message: string, fields: LogFields) => void
}

const defaultLog: HoldLog = {
  info: (message, fields) => logger.info(message, fields),
  warn: (message, fields) => logger.warn(message, fields),
}

export async function sweepSampleHoldLimits(
  deps: SampleHoldDeps,
  limit: number = SAMPLE_HOLD_BATCH_LIMIT,
): Promise<number> {
  const conn = await deps.connect()

  try {
    const { rows } = await conn.query<SweepRow>(
      `SELECT api.sweep_sample_hold_limits($1) AS result`,
      [limit],
    )

    return rows.at(0)?.result.exceededCount ?? 0
  } finally {
    await conn.end()
  }
}

export function createSampleHoldTick(
  deps: SampleHoldDeps,
  limit: number = SAMPLE_HOLD_BATCH_LIMIT,
  log: HoldLog = defaultLog,
): () => Promise<void> {
  return async () => {
    const startedAt = Date.now()

    try {
      const exceededCount = await sweepSampleHoldLimits(deps, limit)
      log.info('sample hold sweep complete', {
        exceededCount,
        durationMs: Date.now() - startedAt,
      })
    } catch (error) {
      log.warn('sample hold sweep failed', {
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - startedAt,
      })
    }
  }
}

const holdSweep = createBackgroundSweep('sample-hold')

export interface StartSampleHoldOptions {
  deps?: SampleHoldDeps
  intervalMs?: number
  log?: HoldLog
}

export function startSampleHoldScheduler(
  options: StartSampleHoldOptions = {},
): void {
  const deps = options.deps ?? { connect: defaultConnect }
  const intervalMs = options.intervalMs ?? SAMPLE_HOLD_INTERVAL_MS

  holdSweep.start(
    createSampleHoldTick(deps, SAMPLE_HOLD_BATCH_LIMIT, options.log),
    intervalMs,
  )
}

export function stopSampleHoldScheduler(): void {
  holdSweep.stop()
}

async function defaultConnect(): Promise<HoldConnection> {
  const client = new PooledClient({ connectionString: env.DATABASE_URL })
  await client.connect()

  return {
    query: async (text, values = []) => client.query(text, values),
    end: () => client.end(),
  }
}
