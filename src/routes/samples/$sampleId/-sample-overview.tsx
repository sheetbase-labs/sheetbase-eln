import { Link } from '@tanstack/react-router'

import { DescriptionList, Section } from '#/components/ui/layout'
import { formatSampleEventDayTime } from '#/components/samples/sample-history'
import { formatMagnitude, formatNumber } from '#/lib/format-numbers'
import type { SampleMeasurement } from '#/lib/samples'
import { t } from '#/copy'

export const OVERVIEW_ROWS = 5

function measured(row: SampleMeasurement): string {
  const value =
    row.valueText != null
      ? formatNumber(row.valueText)
      : row.value != null
        ? (formatMagnitude(row.value) ??
          row.value.toLocaleString('en-GB', { maximumFractionDigits: 2 }))
        : '—'

  return row.unit ? `${value} ${row.unit}` : value
}

/** The latest results, each line one measurement; the tab has the rest. */
export function SampleResultsSection({
  measurements,
  sampleId,
}: {
  measurements: readonly SampleMeasurement[] | undefined
  sampleId: string
}) {
  if (!measurements?.length) return null

  const latest = [...measurements]
    .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))
    .slice(0, OVERVIEW_ROWS)

  return (
    <Section
      title={t('library.samples.summary.results')}
      count={measurements.length}
      action={
        <Link
          to="/samples/$sampleId/measurements"
          params={{ sampleId }}
          className="text-caption text-link"
        >
          {t('library.samples.summary.allResults')}
        </Link>
      }
    >
      <DescriptionList
        labelWidth={160}
        items={latest.map((row): [string, React.ReactNode] => [
          row.measurement,
          <span key={row.id}>
            <span className="font-medium">{measured(row)}</span>
            <span className="text-fg-muted">
              {row.method ? ` · ${row.method}` : ''} ·{' '}
              {formatSampleEventDayTime(row.measuredAt)}
            </span>
          </span>,
        ])}
      />
    </Section>
  )
}
