import { z } from 'zod'
import { nextCronAfter, parseCron } from './pipeline-cron'
import { PIPELINE_TRIGGER_EVENT_NAMES, resolveEventAlias } from './event-names'
import { dateTimeFormat } from '#/lib/intl-cache'

export type PipelineScheduleKind = 'interval' | 'daily' | 'cron' | 'event'

export type InputBinding =
  | { mode: 'pinned'; versionId: string }
  | { mode: 'latest'; datasetId: string }
  | { mode: 'incremental'; datasetId: string }

export const INPUT_BINDING_MODES = ['pinned', 'latest', 'incremental'] as const

export type MissedRunPolicy = 'run_once' | 'skip'

export const MISSED_RUN_POLICIES = ['run_once', 'skip'] as const

export const MISSED_RUN_GRACE_MINUTES = 5

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const INPUT_NAME_RE = /^[a-z][a-z0-9_]{0,47}$/

export const LEGACY_DATASET_VERSION_EVENT = 'dataset_version_created' as const

export interface ScheduleSpecCommon {
  parameters?: Record<string, z.core.util.JSONType>

  inputVersions?: Record<string, string>
  inputs?: Record<string, InputBinding>
  missedRunPolicy?: MissedRunPolicy
}

export interface IntervalSpec extends ScheduleSpecCommon {
  intervalMinutes: number
}

export interface DailySpec extends ScheduleSpecCommon {
  dailyAt: string

  timeZone?: string
}

export interface CronSpec extends ScheduleSpecCommon {
  cron: string

  timeZone?: string
}

export interface EventSpec extends ScheduleSpecCommon {
  eventType: string

  datasetId?: string | null

  instrumentId?: string | null

  inputName?: string
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Stored and HTTP event names enter here untrusted; decode the string before resolving catalogue aliases.
export function normalizeTriggerEventName(name: unknown): string | null {
  const parsed = z.string().min(1).safeParse(name)

  if (!parsed.success) return null

  const canonical =
    parsed.data === LEGACY_DATASET_VERSION_EVENT
      ? 'dataset.versioned'
      : resolveEventAlias(parsed.data)

  return PIPELINE_TRIGGER_EVENTS.includes(canonical) ? canonical : null
}

export const PIPELINE_TRIGGER_EVENTS: readonly string[] = Object.freeze([
  ...PIPELINE_TRIGGER_EVENT_NAMES,
])

export const DAILY_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

export type ScheduleSpecError = { message: string } | null

const scheduleEnvelope = z.object({
  intervalMinutes: z.unknown().optional(),
  dailyAt: z.unknown().optional(),
  cron: z.unknown().optional(),
  timeZone: z.unknown().optional(),
  eventType: z.unknown().optional(),
  datasetId: z.unknown().optional(),
  instrumentId: z.unknown().optional(),
  inputName: z.unknown().optional(),
  missedRunPolicy: z.unknown().optional(),
  parameters: z.unknown().optional(),
  inputs: z.unknown().optional(),
})

const inputBindingEnvelope = z.object({
  mode: z.unknown().optional(),
  versionId: z.unknown().optional(),
  datasetId: z.unknown().optional(),
})

const objectContainer = z.custom<object>(
  (value) => z.record(z.string(), z.unknown()).safeParse(value).success,
)

const timeZoneSchema = z.string().refine(isIanaTimeZone).nullish()
const uuidSchema = z.string().regex(UUID_RE)

export function validateScheduleSpec(
  kind: PipelineScheduleKind,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- HTTP and stored schedule specs are decoded immediately, then each field is validated in the established diagnostic order.
  spec: unknown,
): ScheduleSpecError {
  const parsed = scheduleEnvelope.safeParse(spec)

  if (!parsed.success) {
    return { message: 'schedule spec must be an object' }
  }

  const record = parsed.data
  const common = validateCommonSpec(kind, record)

  if (common) return common

  if (kind === 'interval') {
    if (
      !z.number().int().min(1).max(525_600).safeParse(record.intervalMinutes)
        .success
    ) {
      return {
        message: 'intervalMinutes must be an integer between 1 and 525600',
      }
    }

    return null
  }

  if (kind === 'daily') {
    if (!z.string().regex(DAILY_RE).safeParse(record.dailyAt).success) {
      return { message: 'dailyAt must be an HH:MM time' }
    }

    if (!timeZoneSchema.safeParse(record.timeZone).success) {
      return { message: 'timeZone must be a valid IANA time zone name' }
    }

    return null
  }

  if (kind === 'cron') {
    const cron = z
      .string()
      .refine((value) => parseCron(value) !== null)
      .safeParse(record.cron)

    if (!cron.success) {
      return {
        message:
          'cron must be five fields: minute hour day-of-month month day-of-week',
      }
    }

    if (!timeZoneSchema.safeParse(record.timeZone).success) {
      return { message: 'timeZone must be a valid IANA time zone name' }
    }

    if (nextCronAfter(cron.data, zoneOf(record), new Date()) === null) {
      return { message: 'cron never fires' }
    }

    return null
  }

  if (normalizeTriggerEventName(record.eventType) === null) {
    return { message: 'eventType must be a triggerable catalogue event name' }
  }

  if (!z.string().nullish().safeParse(record.datasetId).success) {
    return { message: 'datasetId must be a Dataset id or null' }
  }

  if (!uuidSchema.nullish().safeParse(record.instrumentId).success) {
    return { message: 'instrumentId must be an instrument id or null' }
  }

  if (
    !z.string().regex(INPUT_NAME_RE).nullish().safeParse(record.inputName)
      .success
  ) {
    return { message: 'inputName must be a valid input identifier' }
  }

  return null
}

function zoneOf(record: { timeZone?: unknown }): string {
  const zone = z.string().min(1).safeParse(record.timeZone)

  return zone.success ? zone.data : 'UTC'
}

function validateCommonSpec(
  kind: PipelineScheduleKind,
  record: z.infer<typeof scheduleEnvelope>,
): ScheduleSpecError {
  if (
    !z.enum(MISSED_RUN_POLICIES).nullish().safeParse(record.missedRunPolicy)
      .success
  ) {
    return { message: 'missedRunPolicy must be run_once or skip' }
  }

  if (!objectContainer.nullish().safeParse(record.parameters).success) {
    return { message: 'parameters must be an object' }
  }

  if (record.inputs === undefined || record.inputs === null) return null

  const inputs = objectContainer.safeParse(record.inputs)

  if (!inputs.success) {
    return { message: 'inputs must be an object' }
  }

  for (const [name, raw] of Object.entries(inputs.data)) {
    if (!INPUT_NAME_RE.test(name)) {
      return { message: `input ${name} is not a valid input identifier` }
    }

    const parsedBinding = inputBindingEnvelope.safeParse(raw)

    if (!parsedBinding.success) {
      return { message: `input ${name} needs a binding` }
    }

    const binding = parsedBinding.data

    if (binding.mode === 'pinned') {
      if (!uuidSchema.safeParse(binding.versionId).success) {
        return { message: `input ${name} needs a Dataset Version to pin` }
      }
    } else if (binding.mode === 'latest' || binding.mode === 'incremental') {
      if (!uuidSchema.safeParse(binding.datasetId).success) {
        return { message: `input ${name} needs a Dataset` }
      }

      if (binding.mode === 'incremental' && kind === 'event') {
        return {
          message: `input ${name}: an event trigger already runs only on new data`,
        }
      }
    } else {
      return { message: `input ${name} has an unknown mode` }
    }
  }

  return null
}

export function specBindings(spec: ScheduleSpecCommon) {
  const bindings = Object.fromEntries(
    Object.entries(spec.inputVersions ?? {}).flatMap(
      ([name, versionId]): Array<[string, InputBinding]> => {
        const parsed = z.string().safeParse(versionId)

        return parsed.success
          ? [[name, { mode: 'pinned', versionId: parsed.data }]]
          : []
      },
    ),
  )

  return { ...bindings, ...spec.inputs }
}

export function specTimeZone(spec: { timeZone?: unknown }): string {
  return zoneOf(spec)
}

export function nextRunAt(
  kind: 'interval' | 'daily' | 'cron',
  spec: IntervalSpec | DailySpec | CronSpec,
  from: Date,
): Date | null {
  const error = validateScheduleSpec(kind, spec)

  if (error) return null

  if (kind === 'cron') {
    const cron = z
      .object({ cron: z.string(), timeZone: z.string().nullish() })
      .safeParse(spec)

    if (!cron.success) return null

    const zone = cron.data.timeZone ?? 'UTC'

    return isIanaTimeZone(zone)
      ? nextCronAfter(cron.data.cron, zone, from)
      : null
  }

  if (kind === 'interval') {
    const interval = z.object({ intervalMinutes: z.number() }).safeParse(spec)

    return interval.success
      ? new Date(from.getTime() + interval.data.intervalMinutes * 60_000)
      : null
  }

  const daily = z
    .object({ dailyAt: z.string(), timeZone: z.string().nullish() })
    .safeParse(spec)

  if (!daily.success) return null

  const zone = daily.data.timeZone ?? 'UTC'

  if (!isIanaTimeZone(zone)) return null

  return nextDailyInZone(from, daily.data.dailyAt, zone)
}

interface ZonedClock {
  y: number
  mo: number
  d: number

  offsetMs: number
}

function zonedParts(at: Date, zone: string): ZonedClock {
  const parts = dateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(at)

  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0)

  const hour = get('hour') % 24

  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    hour,
    get('minute'),
    get('second'),
  )

  return {
    y: get('year'),
    mo: get('month'),
    d: get('day'),
    offsetMs: asUtc - at.getTime(),
  }
}

function nextDailyInZone(from: Date, dailyAt: string, zone: string): Date {
  const [hour, minute] = dailyAt.split(':').map(Number)
  const now = zonedParts(from, zone)

  const candidate = firstInstantOfWallClock(
    Date.UTC(now.y, now.mo - 1, now.d, hour, minute),
    now.offsetMs,
    zone,
  )

  if (candidate <= from.getTime()) {
    const tomorrow = zonedParts(new Date(from.getTime() + 86_400_000), zone)

    return new Date(
      firstInstantOfWallClock(
        Date.UTC(tomorrow.y, tomorrow.mo - 1, tomorrow.d, hour, minute),
        tomorrow.offsetMs,
        zone,
      ),
    )
  }

  return new Date(candidate)
}

function firstInstantOfWallClock(
  wallAsUtc: number,
  offsetMs: number,
  zone: string,
): number {
  const instant = wallAsUtc - offsetMs

  for (const shiftMinutes of [60, 30]) {
    const earlier = instant - shiftMinutes * 60_000

    if (earlier + zonedParts(new Date(earlier), zone).offsetMs === wallAsUtc) {
      return earlier
    }
  }

  return instant
}

export function upcomingRuns(
  kind: 'interval' | 'daily' | 'cron',
  spec: IntervalSpec | DailySpec | CronSpec,
  from: Date,
  count: number,
): Date[] {
  const runs: Date[] = []
  let cursor = from

  for (let i = 0; i < count; i += 1) {
    const next = nextRunAt(kind, spec, cursor)

    if (!next) break
    runs.push(next)
    cursor = next
  }

  return runs
}

const IANA_TZ_RE = /^(?:[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+|UTC|GMT)$/

export function isIanaTimeZone(value: string): boolean {
  if (!IANA_TZ_RE.test(value)) return false

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })

    return true
  } catch {
    return false
  }
}
