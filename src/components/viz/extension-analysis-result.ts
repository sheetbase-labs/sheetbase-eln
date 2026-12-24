import { z } from 'zod'

import { t } from '#/copy'
import type { ResolvedDataset } from '#/lib/chart-data'
import { materialiseChart } from '#/lib/chart-spec'
import type {
  ChartColumn,
  ChartRow,
  ChartSpec,
  ChartTypeParams,
  MaterialisedChart,
} from '#/lib/chart-spec'
import { EXTENSION_CHART_TYPES } from '#/lib/extensions/points'

const outcomeSchema = z.object({
  columns: z.array(
    z.object({ name: z.string(), type: z.enum(['number', 'text']) }),
  ),
  rows: z.array(
    z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
  ),
  chart: z
    .object({
      type: z.enum(EXTENSION_CHART_TYPES),
      x: z.string().optional(),
      y: z.string(),
      group: z.string().optional(),
    })
    .nullable(),
  durationMs: z.number().nonnegative(),
})

export type ExtensionAnalysisOutcome = z.infer<typeof outcomeSchema>

const numericInput = z
  .union([z.number(), z.string().trim().min(1).transform(Number)])
  .pipe(z.number())

export function extensionAnalysisNumber(
  value: ResolvedDataset['rows'][number][string],
): number | null {
  const parsed = numericInput.safeParse(value)

  return parsed.success ? parsed.data : null
}

export async function readExtensionAnalysisResult(response: Response) {
  if (!response.ok) {
    const refusal = z
      .object({ error: z.string() })
      .safeParse(await response.json().catch(() => null))

    throw new Error(
      refusal.success ? refusal.data.error : t('common.errors.generic'),
    )
  }

  return outcomeSchema.parse(await response.json())
}

const DISTRIBUTION_PARAMS: Record<
  'box' | 'histogram' | 'heatmap',
  ChartTypeParams
> = {
  box: { box: { showOutliers: true } },
  histogram: { histogram: { bins: 10 } },
  heatmap: {
    heatmap: { aggregate: 'count', valueField: null, xBins: 10, yBins: 10 },
  },
}

/**
 * Box, histogram and heatmap charts are drawn by the app's own chart code, the
 * same as for a dataset: the result becomes a small table and a spec over it.
 */
function buildDistributionChart(
  outcome: ExtensionAnalysisOutcome,
  chart: NonNullable<ExtensionAnalysisOutcome['chart']> & {
    type: 'box' | 'histogram' | 'heatmap'
  },
) {
  const columns: ChartColumn[] = outcome.columns.map((column) => ({
    id: column.name,
    label: column.name,
    logicalType: column.type === 'number' ? 'decimal' : 'category',
  }))

  const rows: ChartRow[] = outcome.rows.map((row) => ({ ...row }))
  const isHeatmap = chart.type === 'heatmap'
  const group = chart.group ? { fieldId: chart.group } : null
  const x = isHeatmap && chart.x ? { fieldId: chart.x } : null

  const spec: ChartSpec = {
    specVersion: 1,
    type: chart.type,
    datasets: [],
    fields: {
      x,
      y: { fieldId: chart.y },
      series: isHeatmap ? null : group,
      color: null,
      size: null,
      facet: null,
    },
    filters: [],
    transformations: [],
    typeParams: DISTRIBUTION_PARAMS[chart.type],
    display: {
      axes: {
        x: { label: chart.x ?? chart.group, scale: 'linear' },
        y: { label: chart.y, scale: 'linear' },
      },
      series: [],
      legend: { visible: !isHeatmap && group !== null },
      annotations: [],
    },
    overlays: { errorBars: null },
  }

  return { spec, materialised: materialiseChart(spec, columns, rows) }
}

export function buildExtensionChart(outcome: ExtensionAnalysisOutcome): {
  spec: ChartSpec
  materialised: MaterialisedChart
} | null {
  const declared = outcome.chart

  if (!declared || outcome.rows.length === 0) return null

  if (
    declared.type === 'box' ||
    declared.type === 'histogram' ||
    declared.type === 'heatmap'
  )
    return buildDistributionChart(outcome, { ...declared, type: declared.type })

  const chart = { ...declared, x: declared.x ?? '' }

  const xIsText =
    outcome.columns.find((column) => column.name === chart.x)?.type === 'text'

  const groups = new Map<string, ExtensionAnalysisOutcome['rows']>()

  for (const row of outcome.rows) {
    const key = chart.group ? String(row[chart.group] ?? '') : ''
    const group = groups.get(key)

    if (group) group.push(row)
    else groups.set(key, [row])
  }

  const colours = [
    'var(--series-a)',
    'var(--series-b)',
    'var(--series-c)',
    'var(--series-d)',
  ]

  const series = [...groups.entries()].map(([group, rows], index) => ({
    identifier: group || 'result',
    label: group || chart.y,
    color: colours[index % colours.length],
    points: rows.map((row, position) => ({
      x: xIsText ? position + 1 : extensionAnalysisNumber(row[chart.x]),
      y: extensionAnalysisNumber(row[chart.y]),
      yError: null,
      label: xIsText ? String(row[chart.x] ?? '') : group || chart.y,
    })),
  }))

  return {
    spec: {
      specVersion: 1,
      type: chart.type,
      datasets: [],
      fields: {
        x: null,
        y: { fieldId: '' },
        series: null,
        color: null,
        size: null,
        facet: null,
      },
      filters: [],
      transformations: [],
      typeParams: {},
      display: {
        axes: {
          x: { label: chart.x, scale: 'linear' },
          y: { label: chart.y, scale: 'linear' },
        },
        series: series.map((s) => ({
          identifier: s.identifier,
          label: s.label,
          color: s.color,
        })),
        legend: { visible: series.length > 1 },
        annotations: [],
      },
      overlays: { errorBars: null },
    },
    materialised: {
      state: { kind: 'ok' },
      columns: [],
      rows: [],
      series,
      xLabel: chart.x,
      yLabel: chart.y,
      xUnit: undefined,
      yUnit: undefined,
      droppedPoints: 0,
    },
  }
}
