import { z } from 'zod'

import { eventLabel, triggerEventGroup } from './event-names'
import { describeCron, parseCron } from './pipeline-cron'
import {
  MISSED_RUN_POLICIES,
  PIPELINE_TRIGGER_EVENTS,
  specBindings,
  specTimeZone,
  validateScheduleSpec,
} from './pipeline-schedule'
import type {
  InputBinding,
  MissedRunPolicy,
  PipelineScheduleKind,
} from './pipeline-schedule'
import { now as appNow } from '#/lib/clock'
import { formatAgo } from '#/lib/format-date'

export type Repeat =
  'interval' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'cron' | 'event'

export const REPEAT_LABELS: Record<Repeat, string> = {
  interval: 'Every few minutes or hours',
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
  cron: 'Custom (cron expression)',
  event: 'When something happens',
}

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const

export type IntervalUnit = 'minutes' | 'hours' | 'days'

const UNIT_MINUTES: Record<IntervalUnit, number> = {
  minutes: 1,
  hours: 60,
  days: 1440,
}

export type InputMode = 'latest' | 'incremental' | 'pinned' | 'event'

export interface InputDraft {
  mode: InputMode
  datasetId: string
  versionId: string
}

export interface ScheduleDraft {
  repeat: Repeat
  intervalValue: string
  intervalUnit: IntervalUnit

  time: string
  weekday: number
  monthDay: string
  cron: string
  timeZone: string
  eventType: string
  datasetId: string
  instrumentId: string

  inputName: string
  inputs: Record<string, InputDraft | undefined>
  parameters: Record<string, string>
  missedRunPolicy: MissedRunPolicy
}

export function emptyDraft(timeZone: string): ScheduleDraft {
  return {
    repeat: 'daily',
    intervalValue: '1',
    intervalUnit: 'hours',
    time: '09:00',
    weekday: 1,
    monthDay: '1',
    cron: '0 9 * * 1-5',
    timeZone,
    eventType: 'dataset.versioned',
    datasetId: '',
    instrumentId: '',
    inputName: '',
    inputs: {},
    parameters: {},
    missedRunPolicy: 'run_once',
  }
}

export { eventLabel }

export function triggerLabel(kind: string): string {
  switch (kind) {
    case 'manual':
      return 'By hand'
    case 'scheduled':
      return 'On a schedule'
    case 'event':
      return 'When something happened'
    case 'webhook':
      return 'By a webhook'
    default:
      return kind
  }
}

export function eventOptions(): Array<{
  id: string
  label: string
  group: string
  facets: { area: string }
  keywords: string[]
}> {
  return PIPELINE_TRIGGER_EVENTS.map((name) => ({
    id: name,
    label: eventLabel(name),
    group: triggerEventGroup(name),
    facets: { area: triggerEventGroup(name) },
    keywords: [name.replace(/[._]+/g, ' ')],
  }))
}

function parameterText(value: z.core.util.JSONType): string {
  const text = z.string().safeParse(value).data

  if (text !== undefined) return text

  const scalar = z.union([z.number(), z.boolean(), z.null()]).safeParse(value)

  return scalar.success ? String(scalar.data) : JSON.stringify(value)
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function splitTime(time: string): [number, number] | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim())

  return match ? [Number(match[1]), Number(match[2])] : null
}

function cronFor(draft: ScheduleDraft): string {
  const at = splitTime(draft.time)
  const minute = at ? at[1] : 0
  const hour = at ? at[0] : 0

  if (draft.repeat === 'weekdays') return `${minute} ${hour} * * 1-5`

  if (draft.repeat === 'weekly') {
    return `${minute} ${hour} * * ${draft.weekday}`
  }

  if (draft.repeat === 'monthly') {
    return `${minute} ${hour} ${Number(draft.monthDay)} * *`
  }

  return draft.cron.trim()
}

export type ScheduleSpecWire = Record<string, z.core.util.JSONType>

const storedInputBinding = z.union([
  z.object({ mode: z.literal('pinned'), versionId: z.string() }),
  z.object({ mode: z.literal('latest'), datasetId: z.string() }),
  z.object({ mode: z.literal('incremental'), datasetId: z.string() }),
])

const storedScheduleSpec = z.object({
  intervalMinutes: z.number().finite().optional().catch(undefined),
  dailyAt: z.string().optional().catch(undefined),
  cron: z.string().optional().catch(undefined),
  timeZone: z.string().optional().catch(undefined),
  eventType: z.string().optional().catch(undefined),
  datasetId: z.string().nullish().catch(undefined),
  instrumentId: z.string().nullish().catch(undefined),
  inputName: z.string().optional().catch(undefined),
  missedRunPolicy: z.enum(MISSED_RUN_POLICIES).optional().catch(undefined),
  parameters: z.record(z.string(), z.json()).optional().catch(undefined),
  inputs: z.record(z.string(), storedInputBinding).optional().catch(undefined),
  inputVersions: z.record(z.string(), z.string()).optional().catch(undefined),
})

export type ScheduleSpecValues = z.infer<typeof storedScheduleSpec>

function storedSpec(spec: ScheduleSpecWire): ScheduleSpecValues {
  return storedScheduleSpec.parse(spec)
}

export interface ScheduleWrite {
  kind: PipelineScheduleKind
  spec: ScheduleSpecValues
}

export function draftToSchedule(
  draft: ScheduleDraft,
  declaredInputs: string[],
  parameterValues: ScheduleSpecValues['parameters'] = {},
): ScheduleWrite {
  const spec: ScheduleSpecValues = {}
  let kind: PipelineScheduleKind
  const zone = draft.timeZone.trim() || 'UTC'

  if (draft.repeat === 'interval') {
    kind = 'interval'
    spec.intervalMinutes =
      Number(draft.intervalValue) * UNIT_MINUTES[draft.intervalUnit]
  } else if (draft.repeat === 'daily') {
    kind = 'daily'
    spec.dailyAt = draft.time.trim()
    spec.timeZone = zone
  } else if (draft.repeat === 'event') {
    kind = 'event'
    spec.eventType = draft.eventType

    if (draft.datasetId && draft.eventType === 'dataset.versioned') {
      spec.datasetId = draft.datasetId
    }

    if (draft.instrumentId && draft.eventType === 'dataset.versioned') {
      spec.instrumentId = draft.instrumentId
    }

    if (draft.inputName && draft.eventType === 'dataset.versioned') {
      spec.inputName = draft.inputName
    }
  } else {
    kind = 'cron'
    spec.cron = cronFor(draft)
    spec.timeZone = zone
  }

  const inputs: Record<string, InputBinding> = {}

  for (const name of declaredInputs) {
    const input: InputDraft | undefined = draft.inputs[name]

    if (!input || input.mode === 'event') continue

    if (input.mode === 'pinned') {
      inputs[name] = { mode: 'pinned', versionId: input.versionId }
    } else {
      inputs[name] = { mode: input.mode, datasetId: input.datasetId }
    }
  }

  if (Object.keys(inputs).length > 0) spec.inputs = inputs

  if (Object.keys(parameterValues).length > 0) spec.parameters = parameterValues
  spec.missedRunPolicy = draft.missedRunPolicy

  return { kind, spec }
}

export function draftError(
  draft: ScheduleDraft,
  declaredInputs: string[],
): string | null {
  if (draft.repeat === 'interval') {
    const minutes =
      Number(draft.intervalValue) * UNIT_MINUTES[draft.intervalUnit]

    if (
      !Number.isInteger(Number(draft.intervalValue)) ||
      minutes < 1 ||
      minutes > 525_600
    ) {
      return 'Enter a whole number for how often it runs, up to a year.'
    }
  }

  if (
    ['daily', 'weekdays', 'weekly', 'monthly'].includes(draft.repeat) &&
    !splitTime(draft.time)
  ) {
    return 'Enter the time of day as HH:MM.'
  }

  if (draft.repeat === 'monthly') {
    const day = Number(draft.monthDay)

    if (!Number.isInteger(day) || day < 1 || day > 31) {
      return 'Choose a day of the month from 1 to 31.'
    }
  }

  if (draft.repeat === 'cron' && parseCron(draft.cron) === null) {
    return 'A cron expression has five fields: minute, hour, day of month, month, day of week.'
  }

  if (draft.repeat !== 'event' && draft.repeat !== 'interval') {
    const { kind, spec } = draftToSchedule(draft, declaredInputs, {})
    const problem = validateScheduleSpec(kind, spec)

    if (problem && /timeZone/.test(problem.message)) {
      return 'Enter a valid time zone, e.g. Europe/London.'
    }

    if (problem && /never fires/.test(problem.message)) {
      return 'That cron expression never fires.'
    }
  }

  for (const name of declaredInputs) {
    const input: InputDraft | undefined = draft.inputs[name]

    if (!input || input.mode === 'event') continue

    if (input.mode === 'pinned' && !input.versionId) {
      return `Choose which Dataset Version ${name} reads.`
    }

    if (input.mode !== 'pinned' && !input.datasetId) {
      return `Choose which Dataset ${name} follows.`
    }
  }

  return null
}

export function scheduleToDraft(
  schedule: { kind: PipelineScheduleKind; spec: ScheduleSpecWire },
  declaredInputs: string[],
  fallbackZone: string,
): ScheduleDraft {
  const { kind } = schedule
  const spec = storedSpec(schedule.spec)

  const draft = emptyDraft(spec.timeZone || fallbackZone)

  if (kind === 'interval') {
    draft.repeat = 'interval'
    const minutes = Number(spec.intervalMinutes)

    if (minutes % 1440 === 0) {
      draft.intervalUnit = 'days'
      draft.intervalValue = String(minutes / 1440)
    } else if (minutes % 60 === 0) {
      draft.intervalUnit = 'hours'
      draft.intervalValue = String(minutes / 60)
    } else {
      draft.intervalUnit = 'minutes'
      draft.intervalValue = String(minutes)
    }
  } else if (kind === 'daily') {
    draft.repeat = 'daily'
    draft.time = spec.dailyAt ?? draft.time

    draft.timeZone = spec.timeZone || 'UTC'
  } else if (kind === 'cron') {
    const cron = spec.cron ?? ''
    draft.repeat = 'cron'
    draft.cron = cron
    const fields = parseCron(cron)

    if (
      fields &&
      fields.minutes.length === 1 &&
      fields.hours.length === 1 &&
      fields.months.length === 12
    ) {
      const time = `${pad(fields.hours[0])}:${pad(fields.minutes[0])}`

      if (fields.anyDayOfMonth && fields.daysOfWeek.join() === '1,2,3,4,5') {
        draft.repeat = 'weekdays'
        draft.time = time
      } else if (fields.anyDayOfMonth && fields.daysOfWeek.length === 1) {
        draft.repeat = 'weekly'
        draft.time = time
        draft.weekday = fields.daysOfWeek[0]
      } else if (fields.anyDayOfWeek && fields.daysOfMonth.length === 1) {
        draft.repeat = 'monthly'
        draft.time = time
        draft.monthDay = String(fields.daysOfMonth[0])
      }
    }
  } else {
    draft.repeat = 'event'
    draft.eventType = spec.eventType ?? draft.eventType
    draft.datasetId = spec.datasetId ?? ''
    draft.instrumentId = spec.instrumentId ?? ''
    draft.inputName = spec.inputName ?? ''
  }

  const bound =
    kind === 'event' && draft.eventType === 'dataset.versioned'
      ? draft.inputName || declaredInputs[0]
      : undefined

  const bindings = specBindings(spec)

  for (const name of declaredInputs) {
    if (name === bound) {
      draft.inputs[name] = { mode: 'event', datasetId: '', versionId: '' }
    } else if (!(name in bindings)) {
      draft.inputs[name] = { mode: 'latest', datasetId: '', versionId: '' }
    } else {
      const binding = bindings[name]
      draft.inputs[name] =
        binding.mode === 'pinned'
          ? { mode: 'pinned', datasetId: '', versionId: binding.versionId }
          : { mode: binding.mode, datasetId: binding.datasetId, versionId: '' }
    }
  }

  for (const [name, value] of Object.entries(spec.parameters ?? {})) {
    draft.parameters[name] = parameterText(value)
  }

  draft.missedRunPolicy = spec.missedRunPolicy === 'skip' ? 'skip' : 'run_once'

  return draft
}

/**
 * The trigger as a list column says it. A new version of one dataset is named
 * by the dataset alone, under "Starts on"; the full sentence is too long for a
 * row and hides the name, so it belongs in the tooltip.
 */
export function describeScheduleBriefly(
  kind: PipelineScheduleKind,
  stored: ScheduleSpecWire,
  datasetNames: Map<string, string>,
): string {
  const spec = storedSpec(stored)

  const dataset =
    kind === 'event' && spec.eventType === 'dataset.versioned' && spec.datasetId
      ? datasetNames.get(spec.datasetId)
      : undefined

  return dataset ?? describeSchedule(kind, stored, datasetNames)
}

export function describeSchedule(
  kind: PipelineScheduleKind,
  stored: ScheduleSpecWire,
  datasetNames: Map<string, string>,
): string {
  const spec = storedSpec(stored)

  if (kind === 'interval') {
    const minutes = spec.intervalMinutes

    if (minutes === undefined) return '—'

    if (minutes >= 1440 && minutes % 1440 === 0) {
      return minutes === 1440 ? 'Every day' : `Every ${minutes / 1440} days`
    }

    if (minutes >= 60 && minutes % 60 === 0) {
      return minutes === 60 ? 'Every hour' : `Every ${minutes / 60} hours`
    }

    return minutes === 1 ? 'Every minute' : `Every ${minutes} minutes`
  }

  if (kind === 'daily') {
    const at = spec.dailyAt

    if (!at) return '—'

    return `Daily at ${at} (${specTimeZone(spec)})`
  }

  if (kind === 'cron') {
    const cron = spec.cron

    if (!cron || parseCron(cron) === null) return '—'

    return `${describeCron(cron)} (${specTimeZone(spec)})`
  }

  const eventType = spec.eventType

  if (!eventType) return '—'
  const datasetId = spec.datasetId ?? null

  if (!datasetId) return eventLabel(eventType)

  return `${eventLabel(eventType)} · ${datasetNames.get(datasetId) ?? 'Dataset no longer readable'}`
}

export function describeInputs(
  stored: ScheduleSpecWire,
  datasetNames: Map<string, string>,
): string[] {
  const phrases: string[] = []

  for (const [name, binding] of Object.entries(
    specBindings(storedSpec(stored)),
  )) {
    if (binding.mode === 'pinned') {
      phrases.push(`${name}: a fixed Dataset Version`)
      continue
    }

    const dataset = datasetNames.get(binding.datasetId) ?? 'a Dataset'
    phrases.push(
      binding.mode === 'latest'
        ? `${name}: latest version of ${dataset}`
        : `${name}: new versions of ${dataset} only`,
    )
  }

  return phrases
}

export function describeParameters(stored: ScheduleSpecWire): string {
  const parameters = storedSpec(stored).parameters

  if (!parameters) return ''

  return Object.entries(parameters)
    .map(([name, value]) => `${name}=${parameterText(value)}`)
    .join(', ')
}

export function relativeTime(iso: string, now: Date = appNow()): string {
  if (Number.isNaN(Date.parse(iso))) return ''

  return formatAgo(iso, now)
}
