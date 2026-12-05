import { useEffect, useMemo, useState } from 'react'
import { z } from 'zod'

import { t } from '#/copy'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import {
  useDatasetOptions,
  useInstrumentOptions,
} from '#/components/pipelines/schedule-dialog'
import { BoardInput, BoardSelect } from '#/features/pipelines/board/board'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  WEEKDAYS,
  draftError,
  draftToSchedule,
  eventOptions,
  scheduleToDraft,
} from '#/lib/pipeline-schedule-form'
import type { Repeat, ScheduleDraft } from '#/lib/pipeline-schedule-form'
import type { PipelineScheduleKind } from '#/lib/pipeline-schedule'
import type { PipelineScheduleWire } from '#/lib/pipelines/types'
import { defaultTimeZone } from '#/components/pipelines/schedule-form'

const TIMING_KEYS = [
  'intervalMinutes',
  'dailyAt',
  'cron',
  'timeZone',
  'eventType',
  'datasetId',
  'instrumentId',
  'inputName',
] as const

const REPEATS: Repeat[] = [
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'interval',
  'cron',
  'event',
]

const repeatSchema = z.enum([
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'interval',
  'cron',
  'event',
])

const unitSchema = z.enum(['minutes', 'hours', 'days'])

type TextKey = 'time' | 'monthDay' | 'intervalValue' | 'cron'

export interface StartWrite {
  kind: PipelineScheduleKind
  spec: PipelineScheduleWire['spec']
}

const same = (a: StartWrite['spec'], b: StartWrite['spec']) =>
  JSON.stringify(a) === JSON.stringify(b)

function timingOnly(schedule: PipelineScheduleWire, draft: ScheduleDraft) {
  const built = draftToSchedule(draft, [], {})

  const kept = Object.fromEntries(
    Object.entries(schedule.spec).filter(
      ([key]) => !TIMING_KEYS.some((name) => name === key),
    ),
  )

  const timing = Object.fromEntries(
    Object.entries(built.spec).filter(([key]) =>
      TIMING_KEYS.some((name) => name === key),
    ),
  )

  return { kind: built.kind, spec: { ...kept, ...timing } }
}

export function InlineStart({
  schedule,
  inputNames,
  disabled,
  onSave,
}: {
  schedule: PipelineScheduleWire
  inputNames: string[]
  disabled: boolean
  onSave: (write: StartWrite) => void
}) {
  const zone = defaultTimeZone()

  const stored = useMemo(
    () => scheduleToDraft(schedule, inputNames, zone),
    [schedule, inputNames, zone],
  )

  const [draft, setDraft] = useState(stored)
  const [text, setText] = useState<Record<string, string>>({})
  const storedKey = JSON.stringify(stored)

  useEffect(() => {
    setDraft(stored)
    setText({})
    // The stored draft is rebuilt from the schedule; only its content matters.
  }, [storedKey])

  const datasets = useDatasetOptions(
    draft.repeat === 'event',
    notebookDataClient,
  )

  const instruments = useInstrumentOptions(
    draft.repeat === 'event',
    notebookDataClient,
  )

  const shown = { ...draft, ...text }
  const problem = draftError(shown, [])

  const commit = (next: ScheduleDraft) => {
    setDraft(next)
    setText({})

    if (draftError(next, []) !== null) return

    const write = timingOnly(schedule, next)

    if (same(write.spec, schedule.spec) && write.kind === schedule.kind) return

    onSave(write)
  }

  const blur = (key: TextKey, value: string) => {
    if (value === stored[key]) {
      setDraft({ ...draft, [key]: value })
      setText({})

      return
    }

    commit({ ...draft, ...text, [key]: value })
  }

  const field = (key: TextKey, label: string, width: number) => (
    <BoardInput
      style={{ width }}
      mono={key === 'cron'}
      aria-label={label}
      aria-invalid={Boolean(problem)}
      disabled={disabled}
      value={text[key] ?? draft[key]}
      onChange={(event) => setText({ ...text, [key]: event.target.value })}
      onBlur={(event) => blur(key, event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )

  const timed = ['daily', 'weekdays', 'weekly', 'monthly'].includes(
    draft.repeat,
  )

  return (
    <>
      {draft.repeat === 'event' ? null : (
        <BoardSelect
          aria-label={t('features.pipelineStarts.inline.repeat')}
          disabled={disabled}
          value={draft.repeat}
          onChange={(event) =>
            commit({ ...draft, repeat: repeatSchema.parse(event.target.value) })
          }
        >
          {REPEATS.map((repeat) => (
            <option key={repeat} value={repeat}>
              {t(`features.pipelineStarts.inline.repeats.${repeat}`)}
            </option>
          ))}
        </BoardSelect>
      )}
      {draft.repeat === 'weekly' ? (
        <BoardSelect
          aria-label={t('features.pipelineStarts.inline.weekday')}
          disabled={disabled}
          value={String(draft.weekday)}
          onChange={(event) =>
            commit({ ...draft, weekday: Number(event.target.value) })
          }
        >
          {WEEKDAYS.map((name, index) => (
            <option key={name} value={index}>
              {name}
            </option>
          ))}
        </BoardSelect>
      ) : null}
      {draft.repeat === 'monthly' ? (
        <>
          <span className="muted">
            {t('features.pipelineStarts.inline.onDay')}
          </span>
          {field('monthDay', t('features.pipelineStarts.inline.monthDay'), 44)}
        </>
      ) : null}
      {timed ? (
        <>
          <span className="muted">
            {t('features.pipelineStarts.inline.at')}
          </span>
          {field(
            'time',
            t('features.pipelineStarts.composer.scheduleTime'),
            64,
          )}
          <span className="muted">{draft.timeZone}</span>
        </>
      ) : null}
      {draft.repeat === 'interval' ? (
        <>
          <span className="muted">
            {t('features.pipelineStarts.inline.every')}
          </span>
          {field(
            'intervalValue',
            t('features.pipelineStarts.inline.every'),
            48,
          )}
          <BoardSelect
            aria-label={t('features.pipelineStarts.inline.unit')}
            disabled={disabled}
            value={draft.intervalUnit}
            onChange={(event) =>
              commit({
                ...draft,
                intervalUnit: unitSchema.parse(event.target.value),
              })
            }
          >
            {unitSchema.options.map((unit) => (
              <option key={unit} value={unit}>
                {t(`features.pipelineStarts.inline.units.${unit}`)}
              </option>
            ))}
          </BoardSelect>
        </>
      ) : null}
      {draft.repeat === 'cron' ? (
        <>
          {field('cron', t('features.pipelineStarts.inline.cron'), 140)}
          <span className="muted">{draft.timeZone}</span>
        </>
      ) : null}
      {draft.repeat === 'event' ? (
        <>
          {draft.eventType === 'dataset.versioned' ? null : (
            <PickerSelect
              noun="event"
              size="sm"
              aria-label={t('features.pipelineStarts.inline.event')}
              disabled={disabled}
              value={draft.eventType}
              onChange={(id) => commit({ ...draft, eventType: id })}
              options={eventOptions()}
            />
          )}
          {draft.eventType === 'dataset.versioned' ? (
            <>
              <PickerSelect
                noun="dataset"
                size="sm"
                className="w-auto max-w-[200px]"
                aria-label={t('features.pipelineStarts.inline.dataset')}
                disabled={disabled}
                value={draft.datasetId}
                clearLabel={t('data.scheduleDialog.anyDataset')}
                onChange={(id) => commit({ ...draft, datasetId: id })}
                options={(datasets.data ?? []).map((d) => ({
                  id: d.id,
                  label: d.label,
                }))}
              />
              <span className="muted">
                {t('features.pipelineStarts.inline.from')}
              </span>
              <PickerSelect
                noun="instrument"
                size="sm"
                className="w-auto max-w-[200px]"
                aria-label={t('features.pipelineStarts.inline.instrument')}
                disabled={disabled}
                value={draft.instrumentId}
                clearLabel={t('data.scheduleDialog.anyInstrument')}
                onChange={(id) => commit({ ...draft, instrumentId: id })}
                options={(instruments.data ?? []).map((x) => ({
                  id: x.id,
                  label: x.name,
                }))}
              />
            </>
          ) : null}
        </>
      ) : null}
      {problem ? <span className="bad">{problem}</span> : null}
    </>
  )
}
