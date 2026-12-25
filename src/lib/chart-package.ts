import { buildFigure, FIGURE_LAYOUT } from '@sheetbase-labs/sheetbase-explorer'
import type {
  ChartKind as PackageChartKind,
  ChartSpec as PackageChartSpec,
  Dataset as PackageDataset,
  FigureModel,
  FigurePoint,
} from '@sheetbase-labs/sheetbase-explorer'

import { z } from 'zod'

import { withDistinctSeries } from './chart-series-style'
import { CHART_TYPES, CHART_TYPE_LABELS } from './chart-spec'
import type {
  AxisScale,
  ChartSpec,
  ChartType,
  MaterialisedChart,
  MaterialisedSeries,
  ReferenceOverlay,
} from './chart-spec'

export const PACKAGE_X_COLUMN = '__x'
export const PACKAGE_Y_COLUMN = '__y'
export const PACKAGE_SERIES_COLUMN = '__series'

export const PACKAGE_CATEGORY_COLUMN = '__category'

export const PACKAGE_VALUE_COLUMN = '__value'

const POINT_LINE: Partial<Record<ChartType, true>> = {
  line: true,
  scatter: true,
  scatter_line: true,
  connected_scatter: true,
  strip: true,
}

const BAR: Partial<Record<ChartType, true>> = {
  bar: true,
  grouped_bar: true,
  stacked_bar: true,
  summary: true,
}

const BOX: Partial<Record<ChartType, true>> = { box: true }
const HEATMAP: Partial<Record<ChartType, true>> = { heatmap: true }

const HISTOGRAM: Partial<Record<ChartType, true>> = { histogram: true }
const VIOLIN: Partial<Record<ChartType, true>> = { violin: true }

export const PACKAGE_FIGURE_TYPES: readonly ChartType[] = CHART_TYPES.filter(
  (type) =>
    POINT_LINE[type] === true ||
    BAR[type] === true ||
    BOX[type] === true ||
    HISTOGRAM[type] === true ||
    VIOLIN[type] === true ||
    HEATMAP[type] === true,
)

export const PACKAGE_UNSUPPORTED_TYPES: readonly ChartType[] = []

export function supportsPackageFigure(type: ChartType): boolean {
  return PACKAGE_FIGURE_TYPES.includes(type)
}

export function packageFigureKind(type: ChartType): PackageChartKind {
  if (BAR[type]) return 'bar'

  if (BOX[type]) return 'box'

  if (HISTOGRAM[type]) return 'histogram'

  if (VIOLIN[type]) return 'violin'

  if (HEATMAP[type]) return 'heatmap'

  if (
    type === 'line' ||
    type === 'scatter_line' ||
    type === 'connected_scatter'
  )
    return 'line'

  return 'scatter'
}

export function packageBarLayout(
  spec: ChartSpec,
): NonNullable<PackageChartSpec['barLayout']> {
  if (spec.type === 'stacked_bar') return 'stacked'

  if (spec.typeParams.bar?.stacking === 'stacked') return 'stacked'

  return 'grouped'
}

const NUMBER_CELL = z.number()
const TEXT_CELL = z.string()
const FLAG_CELL = z.boolean()
const SERIES_TEXT = z.coerce.string()

function numeric<Cell>(cell: Cell): number | null {
  const number = NUMBER_CELL.safeParse(cell)

  if (number.success) return Number.isFinite(number.data) ? number.data : null

  const text = TEXT_CELL.safeParse(cell)

  if (text.success && text.data.trim() !== '') {
    const parsed = Number(text.data)

    return Number.isFinite(parsed) ? parsed : null
  }

  const flag = FLAG_CELL.safeParse(cell)

  if (flag.success) return flag.data ? 1 : 0

  return null
}

function seriesLabel<Value>(value: Value): string {
  return value === undefined || value === null ? '—' : SERIES_TEXT.parse(value)
}

function columnMeta(
  key: string,
  kind: 'number' | 'string',
  uniqueCount: number,
): PackageDataset['columns'][number] {
  return { key, kind, nullable: false, uniqueCount }
}

export function buildPackageDataset(
  spec: ChartSpec,
  materialised: MaterialisedChart,
): PackageDataset {
  if (spec.type === 'heatmap') return buildHeatmapDataset(materialised)

  if (spec.type === 'box') return buildBoxDataset(spec, materialised)

  if (spec.type === 'histogram')
    return buildHistogramDataset(spec, materialised)

  if (spec.type === 'violin') return buildViolinDataset(spec, materialised)

  return buildSeriesDataset(spec, materialised)
}

function buildSeriesDataset(
  spec: ChartSpec,
  materialised: MaterialisedChart,
): PackageDataset {
  const dedupe = BAR[spec.type] === true
  const rows: Record<string, z.core.util.JSONType>[] = []
  const seen = new Set<string>()

  for (const series of materialised.series) {
    for (const point of series.points) {
      if (point.x === null || point.y === null) continue

      if (dedupe) {
        const key = `${series.identifier}\u0000${point.x}`

        if (seen.has(key)) continue
        seen.add(key)
      }

      rows.push({
        [PACKAGE_X_COLUMN]: point.x,
        [PACKAGE_Y_COLUMN]: point.y,
        [PACKAGE_SERIES_COLUMN]: series.identifier,
      })
    }
  }

  if (dedupe) {
    rows.sort(
      (a, b) => Number(a[PACKAGE_X_COLUMN]) - Number(b[PACKAGE_X_COLUMN]),
    )
  }

  return {
    name: materialised.yLabel,
    source: 'eln-materialised-chart',
    rows,
    columns: [
      columnMeta(
        PACKAGE_X_COLUMN,
        'number',
        new Set(rows.map((r) => r[PACKAGE_X_COLUMN])).size,
      ),
      columnMeta(
        PACKAGE_Y_COLUMN,
        'number',
        new Set(rows.map((r) => r[PACKAGE_Y_COLUMN])).size,
      ),
      columnMeta(PACKAGE_SERIES_COLUMN, 'string', materialised.series.length),
    ],
  }
}

function buildBoxDataset(
  spec: ChartSpec,
  materialised: MaterialisedChart,
): PackageDataset {
  const yFieldId = spec.fields.y.fieldId
  const seriesFieldId = spec.fields.series?.fieldId ?? null
  const valuesByKey = new Map<string, number[]>()

  for (const row of materialised.rows) {
    const value = numeric(row[yFieldId])

    if (value === null) continue
    const key = seriesFieldId ? seriesLabel(row[seriesFieldId]) : 'all'
    const values = valuesByKey.get(key)

    if (values) values.push(value)
    else valuesByKey.set(key, [value])
  }

  const rows: Record<string, z.core.util.JSONType>[] = []

  for (const series of materialised.series) {
    for (const value of valuesByKey.get(series.identifier) ?? []) {
      rows.push({
        [PACKAGE_CATEGORY_COLUMN]: series.label,
        [PACKAGE_Y_COLUMN]: value,
      })
    }
  }

  return {
    name: materialised.yLabel,
    source: 'eln-materialised-chart',
    rows,
    columns: [
      columnMeta(
        PACKAGE_CATEGORY_COLUMN,
        'string',
        new Set(rows.map((r) => r[PACKAGE_CATEGORY_COLUMN])).size,
      ),
      columnMeta(
        PACKAGE_Y_COLUMN,
        'number',
        new Set(rows.map((r) => r[PACKAGE_Y_COLUMN])).size,
      ),
    ],
  }
}

function buildHistogramDataset(
  spec: ChartSpec,
  materialised: MaterialisedChart,
): PackageDataset {
  const yFieldId = spec.fields.y.fieldId
  const seriesFieldId = spec.fields.series?.fieldId ?? null
  const rows: Record<string, z.core.util.JSONType>[] = []

  for (const row of materialised.rows) {
    const value = numeric(row[yFieldId])

    if (value === null) continue
    rows.push({
      [PACKAGE_X_COLUMN]: value,
      [PACKAGE_SERIES_COLUMN]: seriesFieldId
        ? seriesLabel(row[seriesFieldId])
        : 'all',
    })
  }

  return {
    name: materialised.yLabel,
    source: 'eln-materialised-chart',
    rows,
    columns: [
      columnMeta(
        PACKAGE_X_COLUMN,
        'number',
        new Set(rows.map((r) => r[PACKAGE_X_COLUMN])).size,
      ),
      columnMeta(
        PACKAGE_SERIES_COLUMN,
        'string',
        new Set(rows.map((r) => r[PACKAGE_SERIES_COLUMN])).size,
      ),
    ],
  }
}

function buildViolinDataset(
  spec: ChartSpec,
  materialised: MaterialisedChart,
): PackageDataset {
  const yFieldId = spec.fields.y.fieldId
  const seriesFieldId = spec.fields.series?.fieldId ?? null

  const labelByIdentifier = new Map(
    materialised.series.map((s) => [s.identifier, s.label]),
  )

  const rows: Record<string, z.core.util.JSONType>[] = []

  for (const row of materialised.rows) {
    const value = numeric(row[yFieldId])

    if (value === null) continue
    const key = seriesFieldId ? seriesLabel(row[seriesFieldId]) : 'all'
    rows.push({
      [PACKAGE_CATEGORY_COLUMN]: labelByIdentifier.get(key) ?? key,
      [PACKAGE_Y_COLUMN]: value,
      [PACKAGE_SERIES_COLUMN]: key,
    })
  }

  return {
    name: materialised.yLabel,
    source: 'eln-materialised-chart',
    rows,
    columns: [
      columnMeta(
        PACKAGE_CATEGORY_COLUMN,
        'string',
        new Set(rows.map((r) => r[PACKAGE_CATEGORY_COLUMN])).size,
      ),
      columnMeta(
        PACKAGE_Y_COLUMN,
        'number',
        new Set(rows.map((r) => r[PACKAGE_Y_COLUMN])).size,
      ),
      columnMeta(
        PACKAGE_SERIES_COLUMN,
        'string',
        new Set(rows.map((r) => r[PACKAGE_SERIES_COLUMN])).size,
      ),
    ],
  }
}

function buildHeatmapDataset(materialised: MaterialisedChart): PackageDataset {
  const heatmap = materialised.heatmap
  const rows: Record<string, z.core.util.JSONType>[] = []

  if (heatmap) {
    const yLabels = heatmap.yLabels ?? ['']

    const cellByPosition = new Map(
      heatmap.cells.map((cell) => [`${cell.x},${cell.y}`, cell]),
    )

    for (let y = 0; y < yLabels.length; y++) {
      for (let x = 0; x < heatmap.xLabels.length; x++) {
        const cell = cellByPosition.get(`${x},${y}`)

        if (!cell || cell.value === null) continue
        rows.push({
          [PACKAGE_X_COLUMN]: heatmap.xLabels[x],
          [PACKAGE_Y_COLUMN]: yLabels[y],
          [PACKAGE_VALUE_COLUMN]: cell.value,
        })
      }
    }
  }

  const ordered =
    rows.length > 0 && heatmap ? [...axisOrder(heatmap), ...rows] : rows

  return {
    name: materialised.yLabel,
    source: 'eln-materialised-chart',
    rows: ordered,
    columns: [
      columnMeta(
        PACKAGE_X_COLUMN,
        'string',
        new Set(rows.map((r) => r[PACKAGE_X_COLUMN])).size,
      ),
      columnMeta(
        PACKAGE_Y_COLUMN,
        'string',
        new Set(rows.map((r) => r[PACKAGE_Y_COLUMN])).size,
      ),
      columnMeta(
        PACKAGE_VALUE_COLUMN,
        'number',
        new Set(rows.map((r) => r[PACKAGE_VALUE_COLUMN])).size,
      ),
    ],
  }
}

/**
 * The package lays a heatmap's axes out in the order the labels first appear in
 * the rows, so cells alone would order a bin by whichever row came first (a
 * 1, 8.8, 4.9, 12.7 axis). These rows name every label once, in label order,
 * and carry no value, so the package counts them as labels and draws no cell.
 */
function axisOrder(
  heatmap: NonNullable<MaterialisedChart['heatmap']>,
): Record<string, z.core.util.JSONType>[] {
  const yLabels = heatmap.yLabels ?? ['']
  const length = Math.max(heatmap.xLabels.length, yLabels.length)

  return Array.from({ length }, (_, index) => ({
    [PACKAGE_X_COLUMN]:
      heatmap.xLabels[Math.min(index, heatmap.xLabels.length - 1)] ?? '',
    [PACKAGE_Y_COLUMN]: yLabels[Math.min(index, yLabels.length - 1)] ?? '',
  }))
}

export function toPackageReferenceLines(
  overlays: ReferenceOverlay[] | undefined,
): NonNullable<PackageChartSpec['refLines']> | undefined {
  if (!overlays?.length) return undefined
  const lines: NonNullable<PackageChartSpec['refLines']> = []
  overlays.forEach((overlay, index) => {
    if (overlay.kind === 'hline') {
      lines.push({
        id: `ref-${index}`,
        axis: 'y',
        value: overlay.value,
        label: overlay.label,
      })
    } else if (overlay.kind === 'vline') {
      lines.push({
        id: `ref-${index}`,
        axis: 'x',
        value: overlay.value,
        label: overlay.label,
      })
    }
  })

  return lines.length ? lines : undefined
}

/**
 * The figure writes a line's value after its label. A label that already says
 * the value ("Target ≥ 80 %") is drawn as it was typed, not "Target ≥ 80 % 80".
 */
function withReferenceText(figure: FigureModel, spec: ChartSpec): FigureModel {
  const refLines = figure.refLines.map((line) => {
    const overlay = spec.overlays.references?.[Number(line.id.slice(4))]
    const label = overlay && 'label' in overlay ? overlay.label?.trim() : ''

    return label && namesValue(label, line.value)
      ? { ...line, text: label }
      : line
  })

  return { ...figure, refLines }
}

function namesValue(label: string, value: number): boolean {
  return (label.match(/[-−]?\d[\d,]*(?:\.\d+)?(?:e[-+]?\d+)?/gi) ?? []).some(
    (number) => Number(number.replace('−', '-').replaceAll(',', '')) === value,
  )
}

export function buildPackageChartSpec(
  spec: ChartSpec,
  materialised: MaterialisedChart,
): PackageChartSpec {
  const kind = packageFigureKind(spec.type)
  const isHeatmap = kind === 'heatmap'
  const isBox = kind === 'box'
  const isBar = kind === 'bar'
  const isHistogram = kind === 'histogram'
  const isViolin = kind === 'violin'

  const bandX = isHeatmap || isBox || isViolin
  const grouped = isBar || isHistogram || POINT_LINE[spec.type] === true

  return {
    kind,

    x: isHistogram
      ? PACKAGE_X_COLUMN
      : isBox || isViolin
        ? PACKAGE_CATEGORY_COLUMN
        : PACKAGE_X_COLUMN,
    y: isHistogram ? undefined : PACKAGE_Y_COLUMN,
    group: grouped
      ? PACKAGE_SERIES_COLUMN
      : isBox
        ? PACKAGE_CATEGORY_COLUMN
        : isViolin
          ? PACKAGE_SERIES_COLUMN
          : undefined,
    aggregate: isHeatmap ? 'sum' : 'none',
    size: isHeatmap ? PACKAGE_VALUE_COLUMN : undefined,
    showPoints: isBox ? spec.typeParams.box?.showOutliers !== false : true,
    showGrid: spec.display.gridlines !== false,
    pointSize: 4,
    pointOpacity: spec.display.pointOpacity ?? 1,
    lineWidth: 1.6,
    lineOpacity: 1,
    fillOpacity: 0.2,
    barGap: 0.1,
    barRadius: 2,
    barLayout: isBar ? packageBarLayout(spec) : 'grouped',

    histogramBins: spec.typeParams.histogram?.bins ?? 10,
    histogramBinWidth: spec.typeParams.histogram?.binWidth,

    histogramDensity: false,

    violinBandwidth: undefined,
    palette: [],

    xLabel: isHistogram ? materialised.yLabel : materialised.xLabel,
    yLabel: isHistogram ? undefined : materialised.yLabel,
    xUnit: isHistogram ? materialised.yUnit : materialised.xUnit,
    yUnit: isHistogram ? undefined : materialised.yUnit,
    xMin: bandX ? undefined : spec.display.axes.x.min,
    xMax: bandX ? undefined : spec.display.axes.x.max,
    yMin: isHeatmap || isHistogram ? undefined : spec.display.axes.y.min,
    yMax: isHeatmap || isHistogram ? undefined : spec.display.axes.y.max,
    xScale: bandX ? undefined : spec.display.axes.x.scale,
    yScale: isHeatmap || isHistogram ? undefined : spec.display.axes.y.scale,
    refLines: toPackageReferenceLines(spec.overlays.references),
  }
}

export interface PackageFigureOptions {
  width?: number
  height?: number
  showXAxisTitle?: boolean
  showYAxisTitle?: boolean
}

export function buildPackageFigure(
  spec: ChartSpec,
  materialised: MaterialisedChart,
  options: PackageFigureOptions = {},
): FigureModel | null {
  if (!supportsPackageFigure(spec.type)) return null
  const dataset = buildPackageDataset(spec, materialised)

  if (dataset.rows.length === 0) return null
  const pointLine = POINT_LINE[spec.type] === true

  const packageSpec = buildPackageChartSpec(spec, materialised)

  if (pointLine) packageSpec.kind = 'line'

  const built = buildFigure(dataset, packageSpec, {
    width: options.width ?? FIGURE_LAYOUT.width,
    height: options.height ?? FIGURE_LAYOUT.height,

    showXAxisTitle:
      options.showXAxisTitle ?? (spec.type !== 'box' && spec.type !== 'violin'),
    showYAxisTitle: options.showYAxisTitle ?? true,
  })

  if (!built) return null

  const figure = withReferenceText(
    materialised.firstSeriesLook ? built : withDistinctSeries(built),
    spec,
  )

  if (!pointLine)
    return relabelAxes(applyDisplayOptions(figure, spec), spec, materialised)

  const model = applyDisplayOptions(
    applyRenderSemantics(figure, spec, materialised.series),
    spec,
  )

  return relabelAxes(
    { ...model, ariaLabel: pointLineAriaLabel(spec, materialised) },
    spec,
    materialised,
  )
}

const SUPERSCRIPT = new Map([
  ['-', '⁻'],
  ['0', '⁰'],
  ['1', '¹'],
  ['2', '²'],
  ['3', '³'],
  ['4', '⁴'],
  ['5', '⁵'],
  ['6', '⁶'],
  ['7', '⁷'],
  ['8', '⁸'],
  ['9', '⁹'],
])

// A tick for a very large or very small number: 2×10¹² rather than a run of
// zeros that the axis margin cuts off.
export function compactTickLabel(value: number): string | null {
  const size = Math.abs(value)

  if (!Number.isFinite(value) || size === 0) return null

  if (size < 1_000_000 && size >= 0.001) return null
  const [mantissa, exponent] = value.toExponential(2).split('e')
  const digits = String(Number(mantissa))
  const power = String(Number(exponent))

  return `${digits}×10${power
    .split('')
    .map((c) => SUPERSCRIPT.get(c) ?? c)
    .join('')}`
}

// Tick labels the figure library doesn't make: compact numbers on a numeric
// axis, and the group names under a strip chart, which it draws as a scatter.
function relabelAxes(
  figure: FigureModel,
  spec: ChartSpec,
  materialised: MaterialisedChart,
): FigureModel {
  const compact = (axis: FigureModel['x']): FigureModel['x'] => {
    if (axis.kind === 'band') return axis

    return {
      ...axis,
      ticks: axis.ticks.map((tick) => ({
        ...tick,
        label: compactTickLabel(tick.value) ?? tick.label,
      })),
    }
  }

  const groups = materialised.series.map((item) => item.label)

  const x =
    spec.type === 'strip' && groups.length > 0
      ? {
          ...figure.x,
          ticks: figure.x.ticks
            .filter(
              (tick) =>
                Number.isInteger(tick.value) &&
                tick.value >= 1 &&
                tick.value <= groups.length,
            )
            .map((tick) => ({ ...tick, label: groups[tick.value - 1] })),
        }
      : compact(figure.x)

  return { ...figure, x, y: compact(figure.y) }
}

function pointLineAriaLabel(
  spec: ChartSpec,
  materialised: MaterialisedChart,
): string {
  const withUnit = (label: string, unit: string | undefined) => {
    const trimmed = (unit ?? '').trim()

    return trimmed && !label.includes(`(${trimmed})`)
      ? `${label} (${trimmed})`
      : label
  }

  const axes = `${withUnit(materialised.yLabel, materialised.yUnit)} against ${withUnit(materialised.xLabel, materialised.xUnit)}`

  return `${CHART_TYPE_LABELS[spec.type]} chart of ${axes}`
}

function applyRenderSemantics(
  figure: FigureModel,
  spec: ChartSpec,
  series: MaterialisedSeries[],
): FigureModel {
  const byId = new Map(series.map((s) => [s.identifier, s]))
  const connectAll = spec.type === 'line' || spec.type === 'connected_scatter'

  const modelSeries = figure.series.map((model) => {
    const source = byId.get(model.id)
    const asLine = connectAll || source?.renderAs === 'line'
    const points: FigurePoint[] = model.points.map((point) => ({ ...point }))

    return {
      ...model,
      points,
      line: asLine ? model.line : [],
      markers: source?.renderAs === 'line' ? false : true,
    }
  })

  return { ...figure, series: modelSeries }
}

function applyDisplayOptions(
  figure: FigureModel,
  spec: ChartSpec,
): FigureModel {
  if (spec.display.gridlines === false && figure.gridlines.length > 0) {
    return { ...figure, gridlines: [] }
  }

  return figure
}

export function figureValueToPx(
  figure: FigureModel,
  axis: 'x' | 'y',
  scale: AxisScale,
  value: number,
): number {
  const domain = axis === 'x' ? figure.x.domain : figure.y.domain
  const [v0, v1] = domain

  const [p0, p1] =
    axis === 'x'
      ? [figure.plot.x, figure.plot.x + figure.plot.width]
      : [figure.plot.y + figure.plot.height, figure.plot.y]

  if (scale === 'log') {
    const lv = Math.log10(Math.max(value, Number.MIN_VALUE))
    const l0 = Math.log10(Math.max(v0, Number.MIN_VALUE))
    const l1 = Math.log10(Math.max(v1, Number.MIN_VALUE))

    return p0 + ((lv - l0) / (l1 - l0 || 1)) * (p1 - p0)
  }

  return p0 + ((value - v0) / (v1 - v0 || 1)) * (p1 - p0)
}

export function figureCategoryToPx(figure: FigureModel, value: number): number {
  const bands = figure.x.bands

  if (!bands?.length) return figureValueToPx(figure, 'x', 'linear', value)

  if (bands.length === 1) return bands[0].px
  const parsed = bands.map((band) => Number(band.value))
  const first = parsed[0]
  const last = parsed[parsed.length - 1]

  if (Number.isFinite(first) && Number.isFinite(last) && last !== first) {
    return (
      bands[0].px +
      ((value - first) / (last - first)) *
        (bands[bands.length - 1].px - bands[0].px)
    )
  }

  let nearest = bands[0]
  let nearestDistance = Number.POSITIVE_INFINITY
  bands.forEach((band, index) => {
    const distance = Math.abs((parsed[index] ?? 0) - value)

    if (distance < nearestDistance) {
      nearestDistance = distance
      nearest = band
    }
  })

  return nearest.px
}
