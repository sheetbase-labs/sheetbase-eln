import { useMemo } from 'react'
import { limitNoteText } from '#/lib/censored-value'
import type { LimitNote } from '#/lib/censored-value'
import { analysisFieldIds } from '#/lib/analysis-definition'
import { t } from '#/copy'
import {
  buildCurveFitChart,
  buildRegressionFitChart,
} from '#/components/viz/analysis-charts'
import { AnalysisResultTable } from '#/components/viz/analysis-results'
import { ChartRenderer } from '#/components/viz/chart-renderer'
import { chartRowSchema } from '#/lib/chart-spec'
import type { ChartRow } from '#/lib/chart-spec'
import type { DatasetRowInput } from '#/lib/dataset-product'
import type {
  AnalysisDefinition,
  AnalysisResult,
} from '#/lib/analysis-definition'
import { headlinesOf } from './analysis-headlines'
import type { Headline } from './analysis-headlines'

const MAX_FIGURES = 4

function HeadlineCard({ headline }: { headline: Headline }) {
  return (
    <div className="border-t border-border pt-3">
      {headline.group ? (
        <p className="m-0 mb-2 text-label font-medium text-fg">
          {headline.group}
        </p>
      ) : null}
      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2">
        {headline.stats.map((stat) => (
          <div key={stat.label} className="min-w-0">
            <dt className="text-label text-fg-muted">{stat.label}</dt>
            <dd className="m-0 font-mono text-body tabular-nums text-fg">
              {stat.value}
              {stat.detail ? (
                <span className="block text-caption text-fg-muted">
                  {stat.detail}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      {headline.note ? (
        <p className="m-0 mt-2 break-words font-mono text-caption text-fg-muted">
          {headline.note}
        </p>
      ) : null}
    </div>
  )
}

export interface ColumnLabel {
  id: string
  label: string
}

type FitFigure = NonNullable<ReturnType<typeof buildRegressionFitChart>>

function named(
  figure: FitFigure,
  statistic: Extract<AnalysisDefinition, { kind: 'regression' }>,
  columns: readonly ColumnLabel[],
): FitFigure {
  const labelOf = (fieldId: string, transform: string | undefined) => {
    const label = columns.find((column) => column.id === fieldId)?.label

    if (!label) return null

    return !transform || transform === 'none' ? label : `${transform}(${label})`
  }

  const xLabel =
    labelOf(statistic.predictor.fieldId, statistic.predictorTransform) ??
    figure.materialised.xLabel

  const yLabel =
    labelOf(statistic.outcome.fieldId, statistic.outcomeTransform) ??
    figure.materialised.yLabel

  return {
    spec: {
      ...figure.spec,
      display: {
        ...figure.spec.display,
        axes: {
          x: { ...figure.spec.display.axes.x, label: xLabel },
          y: { ...figure.spec.display.axes.y, label: yLabel },
        },
      },
    },
    materialised: { ...figure.materialised, xLabel, yLabel },
  }
}

function useFitFigures(
  statistic: AnalysisDefinition,
  result: AnalysisResult,
  rows: readonly DatasetRowInput[],
  columns: readonly ColumnLabel[],
) {
  return useMemo(() => {
    if (result.kind === 'curve')
      return result.rows
        .slice(0, MAX_FIGURES)
        .map((row) => ({
          key: row.group,
          figure: buildCurveFitChart(row),
        }))
        .filter((entry) => entry.figure !== null)

    if (
      result.kind === 'regression' &&
      statistic.kind === 'regression' &&
      !statistic.group &&
      rows.length > 0
    ) {
      const fit = result.rows.find((row) => row.group === 'all')

      if (!fit) return []

      const figure = buildRegressionFitChart({
        definition: statistic,
        fit,
        rows: rows.map((row): ChartRow => chartRowSchema.parse(row)),
      })

      return figure
        ? [{ key: 'all', figure: named(figure, statistic, columns) }]
        : []
    }

    return []
  }, [statistic, result, rows, columns])
}

export function AnalysisBlockResult({
  statistic,
  result,
  rows,
  columns,
  limits = [],
}: {
  statistic: AnalysisDefinition
  result: AnalysisResult
  rows: readonly DatasetRowInput[]
  columns: readonly ColumnLabel[]
  /** How results at a limit were counted, per column; those read are shown. */
  limits?: readonly LimitNote[]
}) {
  const headlines = headlinesOf(result)
  const figures = useFitFigures(statistic, result, rows, columns)

  if (headlines.length === 0) return <AnalysisResultTable result={result} />

  const drawn = figures.some(({ figure }) => figure)

  return (
    <div className="space-y-3">
      <div
        className={
          drawn
            ? 'grid gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'
            : 'grid gap-3'
        }
      >
        <div className={drawn ? 'min-w-0 space-y-3' : 'hidden'}>
          {figures.map(({ key, figure }) =>
            figure ? (
              <ChartRenderer
                key={key}
                title={t('features.resultsAnalysis.block.figure')}
                hideTitle
                spec={figure.spec}
                materialised={figure.materialised}
                frozen={null}
                showTableAlternative={false}
                plotHeight={240}
                className="rounded-none border-0 bg-transparent shadow-none"
              />
            ) : null,
          )}
        </div>
        <div
          className={
            drawn
              ? 'min-w-0 space-y-2'
              : 'grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3'
          }
        >
          {headlines.map((headline) => (
            <HeadlineCard key={headline.group ?? 'all'} headline={headline} />
          ))}
        </div>
      </div>
      <LimitNotes statistic={statistic} limits={limits} />
      <details open={!drawn} className="group border-t border-border">
        <summary className="cursor-pointer select-none py-2 text-label text-fg-muted hover:text-fg">
          {t('features.resultsAnalysis.block.working')}
        </summary>
        <div className="pt-1">
          <AnalysisResultTable result={result} />
        </div>
      </details>
    </div>
  )
}

/** One sentence per column the analysis reads that holds results at a limit. */
function LimitNotes({
  statistic,
  limits,
}: {
  statistic: AnalysisDefinition
  limits: readonly LimitNote[]
}) {
  const used = analysisFieldIds(statistic)

  const notes = limits.filter(
    (note) => note.fieldId !== undefined && used.has(note.fieldId),
  )

  if (notes.length === 0) return null

  return (
    <div className="space-y-1">
      {notes.map((note) => (
        <p key={note.column} className="text-caption text-fg-muted">
          {limitNoteText(note)}
        </p>
      ))}
    </div>
  )
}
