import { Stat, StatList } from '#/components/ui/stat-list'
import { useMemo, useState } from 'react'
import { z } from 'zod'

import { DateField } from '#/components/ui/date-field'
import { Select } from '#/components/ui/select'
import { Tooltip } from '#/components/ui/tooltip'
import { t } from '#/copy'
import { now as appNow } from '#/lib/clock'
import { useDisplayTimeZone } from '#/lib/display-time-zone'
import { dayEnd, dayStart, isoDay, resolvePeriod } from '#/lib/report-period'
import type { DateRange, PeriodStart, ReportPeriod } from '#/lib/report-period'
import { Field } from '#/components/ui/input'

const UI_PERIODS = [
  'this_month',
  'last_month',
  'previous_week',
  'last_7_days',
  'last_30_days',
  'custom',
] as const satisfies readonly ReportPeriod[]

const uiPeriodSchema = z.enum(UI_PERIODS)

export interface ReportRangeState {
  period: ReportPeriod
  setPeriod: (period: ReportPeriod) => void
  from: string
  setFrom: (value: string) => void
  to: string
  setTo: (value: string) => void

  range: DateRange | null

  zone: string
  invalid: boolean
}

/**
 * The period a report covers. It follows `start` until the person picks one of
 * their own; `null` means where to open is still being read.
 */
export function useReportRange(start: PeriodStart | null): ReportRangeState {
  const zone = useDisplayTimeZone()
  const [today] = useState(() => isoDay(appNow(), zone))
  const [chosenPeriod, setPeriod] = useState<ReportPeriod | null>(null)
  const [chosenFrom, setFrom] = useState<string | null>(null)
  const [chosenTo, setTo] = useState<string | null>(null)
  const waiting = start === null && chosenPeriod === null
  const period = chosenPeriod ?? start?.period ?? 'last_month'
  const from = chosenFrom ?? start?.from ?? today
  const to = chosenTo ?? start?.to ?? today

  const range = useMemo<DateRange | null>(() => {
    if (waiting) return null

    if (period !== 'custom') return resolvePeriod(period, appNow(), zone)
    const first = dayStart(from, zone)
    const end = dayEnd(to, zone)

    if (!first || !end || end <= first) return null

    return { from: first, to: end }
  }, [waiting, period, from, to, zone])

  return {
    period,
    setPeriod,
    from,
    setFrom,
    to,
    setTo,
    range,
    zone,
    invalid: !waiting && range === null,
  }
}

export function PeriodPicker({ state }: { state: ReportRangeState }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Field
        label={t('spend.controls.period')}
        className="flex-row items-center"
      >
        <Select
          size="sm"
          aria-label={t('spend.controls.period')}
          className="w-40"
          value={state.period}
          onChange={(e) =>
            state.setPeriod(uiPeriodSchema.parse(e.target.value))
          }
        >
          {UI_PERIODS.map((key) => (
            <option key={key} value={key}>
              {t(`spend.periods.${key}`)}
            </option>
          ))}
        </Select>
      </Field>
      {state.period === 'custom' ? (
        <>
          <span className="flex items-center gap-1 text-label text-fg-muted">
            {t('spend.controls.from')}
            <DateField
              size="sm"
              value={state.from || undefined}
              onChange={(day) => state.setFrom(day ?? '')}
              label={t('spend.controls.from')}
              max={state.to || undefined}
              placeholder={t('common.actions.pickDate')}
            />
          </span>
          <span className="flex items-center gap-1 text-label text-fg-muted">
            {t('spend.controls.to')}
            <DateField
              size="sm"
              value={state.to || undefined}
              onChange={(day) => state.setTo(day ?? '')}
              label={t('spend.controls.to')}
              placeholder={t('common.actions.pickDate')}
              min={state.from || undefined}
            />
          </span>
          {state.invalid ? (
            <span role="alert" className="text-label text-danger-text">
              {t('spend.controls.invalidRange')}
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

export interface Figure {
  label: string
  value: string

  tip?: string
}

export function ReportFigures({ figures }: { figures: Figure[] }) {
  return (
    <StatList className="flex flex-wrap gap-x-8 gap-y-2 border-b border-border px-6 py-3 max-md:px-4">
      {figures.map((figure) => (
        <Stat
          key={figure.label}
          className="flex flex-col gap-0.5"
          size="section"
          label={
            figure.tip ? (
              <Tooltip content={figure.tip}>
                <span
                  tabIndex={0}
                  className="cursor-help underline decoration-dotted underline-offset-2"
                >
                  {figure.label}
                </span>
              </Tooltip>
            ) : (
              figure.label
            )
          }
          value={figure.value}
        />
      ))}
    </StatList>
  )
}
