import * as React from 'react'
import {
  FigureSvg,
  serializeChartSvg,
} from '@sheetbase-labs/sheetbase-explorer'
import type { FigureModel } from '@sheetbase-labs/sheetbase-explorer'

import { t } from '#/copy'
import { chartSeriesStyle } from '#/lib/chart-series-style'
import { cn } from '#/lib/utils'
import { registerChartSvgSerializer } from '#/lib/chart-svg-serializer'
import { legendShown } from '#/lib/figure-display'
import { ChartFrame } from './chart-frame'
import { DISTRIBUTION_CHART_TYPES, formatScientific } from '#/lib/chart-spec'
import type {
  ChartSpec,
  ChartType,
  FacetedChart,
  FrozenChart,
  HeatmapMatrix,
  MaterialisedChart,
  MaterialisedSeries,
} from '#/lib/chart-spec'
import {
  buildPackageFigure,
  figureCategoryToPx,
  figureValueToPx,
} from '#/lib/chart-package'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { Card } from '#/components/ui/card'
import { Notice } from '#/components/ui/alert'

const MEASURED_FIELD_TYPES: readonly ChartType[] = [
  ...DISTRIBUTION_CHART_TYPES,
  'summary',
]

registerChartSvgSerializer(serializeChartSvg)

export interface ChartSelection {
  seriesIdentifier: string

  index: number
}

export interface PlotSelectionProps {
  selection: ChartSelection | null
  onSelect: (selection: ChartSelection | null) => void
}

export interface ChartRendererProps {
  title: string
  subtitle?: string
  provenance?: string
  spec: ChartSpec | null
  materialised: MaterialisedChart
  frozen: FrozenChart | null
  loading?: boolean

  error?: string | null
  className?: string
  actions?: React.ReactNode

  hideTitle?: boolean

  /** Only the plot and its legend, for a page that names and frames it. */
  plain?: boolean

  plotHeight?: number

  fillPlot?: boolean

  showTableAlternative?: boolean

  facets?: FacetedChart[]

  facetTotal?: number

  selection?: ChartSelection | null
  onSelectionChange?: (selection: ChartSelection | null) => void
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}

export function ChartRenderer({
  title,
  subtitle,
  provenance,
  spec,
  materialised,
  frozen,
  loading = false,
  error = null,
  className,
  actions,
  plain = false,
  hideTitle = plain,
  plotHeight = 240,
  fillPlot = false,
  showTableAlternative = true,
  facets,
  facetTotal,
  selection = null,
  onSelectionChange,
  expanded = false,
  onExpandedChange,
}: ChartRendererProps) {
  const mode = frozen ? 'snapshot' : 'live'
  const alt = describeChart(spec, materialised, frozen)

  const legend =
    materialised.series.length && legendShown(spec) ? (
      <ChartLegend
        series={materialised.series}
        firstLook={materialised.firstSeriesLook}
      />
    ) : null

  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      provenance={provenance}
      mode={mode}
      alt={alt}
      legend={legend}
      caption={spec?.display.caption}
      loading={loading}
      actions={<>{actions}</>}
      plain={plain}
      className={cn('sheetbase-scope', className)}
      hideTitle={hideTitle}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      fill={fillPlot}
    >
      <ChartResult
        error={error}
        materialised={materialised}
        spec={spec}
        frozen={plain ? null : frozen}
        fillPlot={fillPlot}
        plotHeight={plotHeight}
        facets={facets}
        facetTotal={facetTotal}
        selection={selection}
        onSelect={onSelectionChange ?? (() => {})}
      />
      {showTableAlternative && materialised.state.kind === 'ok' ? (
        <ChartDataAlternative
          materialised={materialised}
          selection={selection}
          onSelect={onSelectionChange ?? (() => {})}
        />
      ) : null}
    </ChartFrame>
  )
}

function ChartResult({
  error,
  materialised,
  spec,
  frozen,
  fillPlot,
  plotHeight = 240,
  facets,
  facetTotal,
  selection,
  onSelect,
}: Pick<
  ChartRendererProps,
  | 'error'
  | 'materialised'
  | 'spec'
  | 'frozen'
  | 'fillPlot'
  | 'plotHeight'
  | 'facets'
  | 'facetTotal'
> &
  PlotSelectionProps) {
  if (error) return <ChartStateMessage tone="error">{error}</ChartStateMessage>

  if (materialised.state.kind !== 'ok')
    return (
      <ChartStateMessage tone="warning">
        {describeState(materialised, spec)}
      </ChartStateMessage>
    )

  if (materialised.series.length === 0 && !materialised.heatmap)
    return (
      <ChartStateMessage tone="muted">
        {describeNoSeries(spec, materialised)}
      </ChartStateMessage>
    )

  return (
    <div className={fillPlot ? 'flex h-full min-h-0 flex-col' : undefined}>
      {fillPlot ? (
        <div className="min-h-0 flex-1">
          <MeasuredPlotHeight>
            {(height) => (
              <ChartPlot
                spec={spec}
                materialised={materialised}
                height={height}
                facets={facets}
                facetTotal={facetTotal}
                selectionProps={{
                  selection,
                  onSelect,
                }}
              />
            )}
          </MeasuredPlotHeight>
        </div>
      ) : (
        <ChartPlot
          spec={spec}
          materialised={materialised}
          height={plotHeight}
          facets={facets}
          facetTotal={facetTotal}
          selectionProps={{
            selection,
            onSelect,
          }}
        />
      )}
      <ChartReadout materialised={materialised} frozen={frozen} spec={spec} />
    </div>
  )
}

function ChartReadout({
  materialised,
  frozen,
  spec,
}: Pick<ChartRendererProps, 'materialised' | 'frozen' | 'spec'>) {
  return (
    <>
      {materialised.transformInvalidCount ? (
        <p role="status" className="mt-1 text-caption text-fg-muted">
          {t('data.chartRenderer.couldTransformed', {
            count: materialised.transformInvalidCount,
            reasons: materialised.transformInvalidReasons?.length
              ? ` (${materialised.transformInvalidReasons.join('; ')})`
              : '',
          })}
        </p>
      ) : null}
      {materialised.limitNotes?.map((note) => (
        <p key={note} role="status" className="mt-1 text-caption text-fg-muted">
          {note}
        </p>
      ))}
      {materialised.droppedPoints > 0 ? (
        <p role="status" className="mt-1 text-caption text-fg-muted">
          {t('data.chartRenderer.omittedMissingNonNumeric', {
            count: materialised.droppedPoints,
          })}
        </p>
      ) : null}
      {materialised.sampling ? (
        <p role="status" className="mt-1 text-caption text-fg-muted">
          {t('data.chartRenderer.showingPointsStatisticsUse', {
            sampledCount: materialised.sampling.sampledCount,
            totalCount: materialised.sampling.totalCount,
            analysisCount: materialised.sampling.analysisCount,
          })}
        </p>
      ) : null}
      {frozen || spec?.datasets[0]?.datasetVersionId ? (
        <p role="status" className="mt-1 text-caption text-fg-muted">
          {frozen?.exclusionPolicy === 'exclude_bound_fields'
            ? t('data.chartRenderer.flagPolicyExcludeRows')
            : t('data.chartRenderer.flagPolicyIncludeAll')}
        </p>
      ) : null}
      {materialised.fit ? (
        <p className="mt-1 text-caption text-fg-muted">
          {materialised.fit.error
            ? t('data.chartRenderer.olsFitUnavailable', {
                replaceAll: materialised.fit.error.replaceAll('_', ' '),
              })
            : t('data.chartRenderer.olsRN', {
                equation: materialised.fit.equation,
                value: formatScientific(materialised.fit.r2),
                n: materialised.fit.n,
              })}
        </p>
      ) : null}
    </>
  )
}

function ChartDataAlternative({
  materialised,
  selection,
  onSelect,
}: {
  materialised: MaterialisedChart
} & PlotSelectionProps) {
  return materialised.heatmap ? (
    <HeatmapTableAlternative
      heatmap={materialised.heatmap}
      valueLabel={materialised.yLabel}
      selection={selection}
      onSelect={onSelect}
    />
  ) : materialised.rows.length > 0 ? (
    <ChartTableAlternative materialised={materialised} />
  ) : null
}

function MeasuredPlotHeight({
  children,
  fallback = 480,
}: {
  children: (height: number) => React.ReactNode
  fallback?: number
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [height, setHeight] = React.useState(fallback)
  React.useLayoutEffect(() => {
    const node = ref.current

    if (!node) return

    const apply = () => {
      const next = Math.floor(node.getBoundingClientRect().height)

      if (next > 0) setHeight(Math.max(160, next))
    }

    apply()

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(apply)
    observer.observe(node)

    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref} className="h-full min-h-0 w-full">
      {children(height)}
    </div>
  )
}

function ChartPlot({
  spec,
  materialised,
  height,
  facets,
  facetTotal,
  selectionProps,
}: {
  spec: ChartSpec | null
  materialised: MaterialisedChart
  height: number
  facets?: FacetedChart[]
  facetTotal?: number
  selectionProps: PlotSelectionProps
}) {
  if (facets && facets.length > 0) {
    return (
      <div className="w-full">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {facets.map((facet) => (
            <Card
              padding="sm"
              tone="plain"
              key={facet.value}

              aria-label={t('data.chartRenderer.ariaFacet', {
                value: facet.value,
              })}
            >
              <p className="mb-1 text-caption font-medium text-fg-muted">
                {facet.value}
              </p>
              <ChartPlot
                spec={spec}
                materialised={facet.chart}
                height={height * 0.7}
                selectionProps={selectionProps}
              />
            </Card>
          ))}
        </div>
        {facetTotal !== undefined && facetTotal > facets.length ? (
          <p className="mt-1 text-caption text-fg-muted">
            {t('data.chartRenderer.showingGroupsNarrowData', {
              length: facets.length,
              facetTotal,
            })}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <PackageFigurePlot
      spec={spec}
      materialised={materialised}
      height={height}
      selectionProps={selectionProps}
    />
  )
}

function PackageFigurePlot({
  spec,
  materialised,
  height,
  selectionProps,
}: {
  spec: ChartSpec | null
  materialised: MaterialisedChart
  height: number
  selectionProps: PlotSelectionProps
}) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(640)
  React.useLayoutEffect(() => {
    const node = containerRef.current

    if (!node) return

    const apply = () => {
      const next = Math.floor(node.getBoundingClientRect().width)

      if (next > 0) setWidth(Math.max(240, next))
    }

    apply()

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(apply)
    observer.observe(node)

    return () => observer.disconnect()
  }, [])

  const figure = React.useMemo(
    () =>
      spec ? buildPackageFigure(spec, materialised, { width, height }) : null,
    [spec, materialised, width, height],
  )

  if (!figure)
    return (
      <ChartStateMessage tone="muted">
        {spec?.type === 'heatmap'
          ? t('data.chartRenderer.heatmapGridAvailable')
          : spec && MEASURED_FIELD_TYPES.includes(spec.type)
            ? describeNoNumericValues(materialised)
            : t('data.chartRenderer.chartHasNumericX')}
      </ChartStateMessage>
    )

  return (
    <div
      ref={containerRef}
      role="group"
      tabIndex={0}
      aria-label={figure.ariaLabel}
      className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ height }}
      onKeyDown={(event) =>
        handlePlotKeyDown(event, materialised, selectionProps)
      }
    >
      <PackageFigureSvg
        figure={figure}
        spec={spec}
        materialised={materialised}
        width={width}
        height={height}
        selectionProps={selectionProps}
      />
    </div>
  )
}

function PackageFigureSvg({
  figure,
  spec,
  materialised,
  width,
  height,
  selectionProps,
}: {
  figure: FigureModel
  spec: ChartSpec | null
  materialised: MaterialisedChart
  width: number
  height: number
  selectionProps: PlotSelectionProps
}) {
  const type = spec?.type ?? 'line'
  const xScale = spec?.display.axes.x.scale ?? 'linear'
  const yScale = spec?.display.axes.y.scale ?? 'linear'
  const plot = figure.plot

  const bandX = (figure.x.bands?.length ?? 0) > 0

  const yPx = (value: number) => {
    const px = figureValueToPx(figure, 'y', yScale, value)

    return Math.min(plot.y + plot.height, Math.max(plot.y, px))
  }

  const xPx = (value: number) =>
    bandX
      ? figureCategoryToPx(figure, value)
      : figureValueToPx(figure, 'x', xScale, value)

  const references = spec?.overlays.references ?? []
  const annotations = spec?.display.annotations ?? []

  const numericX = type !== 'heatmap' && type !== 'box'
  const numericY = type !== 'heatmap'

  const packageRefLines: 'both' | 'y' | 'none' =
    type === 'heatmap' ? 'none' : bandX ? 'y' : 'both'

  const errorPoints = materialised.series.flatMap((series) =>
    series.points.flatMap((point) =>
      point.x !== null && point.y !== null && point.yError != null
        ? [{ series, x: point.x, y: point.y, yError: point.yError }]
        : [],
    ),
  )

  return (
    <svg
      className="h-full w-full"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <FigureSvg figure={figure} ariaLabel={figure.ariaLabel} />
      <g pointerEvents="none">
        {references.map((overlay, index) => {
          if (overlay.kind === 'band') {
            if (overlay.axis === 'y' && !numericY) return null

            if (overlay.axis === 'x' && !numericX) return null

            return overlay.axis === 'y' ? (
              <rect
                key={`band-${index}`}
                x={plot.x}
                width={plot.width}
                y={yPx(overlay.hi)}
                height={Math.max(0, yPx(overlay.lo) - yPx(overlay.hi))}
                fill="var(--muted)"
                fillOpacity={0.25}
              />
            ) : (
              <rect
                key={`band-${index}`}
                y={plot.y}
                height={plot.height}
                x={xPx(overlay.lo)}
                width={Math.max(0, xPx(overlay.hi) - xPx(overlay.lo))}
                fill="var(--muted)"
                fillOpacity={0.25}
              />
            )
          }

          if (overlay.kind === 'identity') {
            if (!numericX || !numericY) return null
            const [d0, d1] = figure.x.domain

            return (
              <line
                key={`identity-${index}`}
                x1={xPx(d0)}
                y1={yPx(d0)}
                x2={xPx(d1)}
                y2={yPx(d1)}
                stroke="var(--muted-foreground)"
                strokeDasharray="2 6"
              />
            )
          }

          if (
            overlay.kind === 'hline' &&
            packageRefLines === 'none' &&
            numericY
          ) {
            const y = yPx(overlay.value)

            return (
              <line
                key={`hline-${index}`}
                x1={plot.x}
                x2={plot.x + plot.width}
                y1={y}
                y2={y}
                stroke="var(--muted-foreground)"
                strokeDasharray="4 4"
              />
            )
          }

          if (
            overlay.kind === 'vline' &&
            packageRefLines !== 'both' &&
            numericX
          ) {
            const x = xPx(overlay.value)

            return (
              <line
                key={`vline-${index}`}
                x1={x}
                x2={x}
                y1={plot.y}
                y2={plot.y + plot.height}
                stroke="var(--muted-foreground)"
                strokeDasharray="4 4"
              />
            )
          }

          return null
        })}
        {errorPoints.map(({ series, x, y, yError }, index) => {
          const cx = xPx(x)
          const hi = yPx(y + yError)
          const lo = yPx(y - yError)

          return (
            <g
              key={`error-${series.identifier}-${index}`}
              stroke="var(--muted-foreground)"
              strokeWidth={1}
            >
              <line x1={cx} x2={cx} y1={hi} y2={lo} />
              <line x1={cx - 3} x2={cx + 3} y1={hi} y2={hi} />
              <line x1={cx - 3} x2={cx + 3} y1={lo} y2={lo} />
            </g>
          )
        })}
        {annotations.map((annotation, index) => {
          if (!numericX || !numericY) return null
          const cx = xPx(annotation.x)
          const cy = yPx(annotation.y)

          return (
            <g key={`annotation-${index}`}>
              <circle
                cx={cx}
                cy={cy}
                r={4}
                fill="var(--foreground)"
                stroke="var(--background)"
              />
              <text
                x={cx}
                y={cy - 6}
                textAnchor="middle"
                fontSize={10}
                fill="var(--muted-foreground)"
              >
                {annotation.label}
              </text>
            </g>
          )
        })}
      </g>
      <g>{plotHitTargets(figure, materialised, selectionProps)}</g>
    </svg>
  )
}

function plotHitTargets(
  figure: FigureModel,
  materialised: MaterialisedChart,
  selectionProps: PlotSelectionProps,
): React.ReactNode[] {
  const targets: React.ReactNode[] = []
  figure.series.forEach((series) => {
    series.points.forEach((point) => {
      if (point.py === undefined) return
      targets.push(
        <circle
          key={`hit-${series.id}-${point.rowId ?? point.index}`}
          cx={point.px}
          cy={point.py}
          r={9}
          fill="transparent"
          className="cursor-pointer"
          onClick={() =>
            selectionProps.onSelect({
              seriesIdentifier: series.id,
              index: point.index,
            })
          }
        />,
      )
    })
  })

  const binIndexByLabel = new Map(
    (figure.bins ?? []).map((bin) => [bin.label, bin.index]),
  )

  figure.bars?.forEach((bar) => {
    const series = materialised.series.find(
      (item) => item.identifier === bar.seriesId,
    )

    const pointIndex = series
      ? series.points.findIndex((point) => String(point.x) === bar.category)
      : -1

    const index =
      pointIndex >= 0 ? pointIndex : (binIndexByLabel.get(bar.category) ?? -1)

    targets.push(
      <rect
        key={`hit-bar-${bar.seriesId}-${bar.category}`}
        x={bar.x}
        y={bar.y}
        width={bar.width}
        height={bar.height}
        fill="transparent"
        className={index >= 0 ? 'cursor-pointer' : undefined}
        onClick={
          index >= 0
            ? () =>
                selectionProps.onSelect({
                  seriesIdentifier: bar.seriesId,
                  index,
                })
            : undefined
        }
      >
        <title>
          {`${series?.label ?? bar.seriesId} · ${bar.category}: ${formatScientific(bar.value)}`}
        </title>
      </rect>,
    )
  })
  figure.boxes?.forEach((box) => {
    const series = materialised.series.find(
      (item) => item.identifier === box.seriesId || item.label === box.seriesId,
    )

    targets.push(
      <rect
        key={`hit-box-${box.seriesId}-${box.category}`}
        x={box.x}
        y={Math.min(box.yWhiskerLow, box.yWhiskerHigh)}
        width={box.width}
        height={Math.max(1, Math.abs(box.yWhiskerLow - box.yWhiskerHigh))}
        fill="transparent"
        className={series ? 'cursor-pointer' : undefined}
        onClick={
          series
            ? () =>
                selectionProps.onSelect({
                  seriesIdentifier: series.identifier,
                  index: 0,
                })
            : undefined
        }
      >
        <title>
          {t('data.chartRenderer.medianIqrWhiskers', {
            value: series?.label ?? box.category,
            value2: formatScientific(box.median),
            value3: formatScientific(box.q1),
            value4: formatScientific(box.q3),
            value5: formatScientific(box.whiskerLow),
            value6: formatScientific(box.whiskerHigh),
          })}
        </title>
      </rect>,
    )
  })
  figure.violins?.forEach((violin) => {
    const series = materialised.series.find(
      (item) =>
        item.identifier === violin.seriesId || item.label === violin.category,
    )

    targets.push(
      <rect
        key={`hit-violin-${violin.seriesId}-${violin.category}`}
        x={violin.x}
        y={figure.plot.y}
        width={violin.width}
        height={figure.plot.height}
        fill="transparent"
        className={series ? 'cursor-pointer' : undefined}
        onClick={
          series
            ? () =>
                selectionProps.onSelect({
                  seriesIdentifier: series.identifier,
                  index: 0,
                })
            : undefined
        }
      >
        <title>
          {t('data.chartRenderer.medianIqrWhiskers', {
            value: series?.label ?? violin.category,
            value2: formatScientific(violin.box.median),
            value3: formatScientific(violin.box.q1),
            value4: formatScientific(violin.box.q3),
            value5: formatScientific(violin.box.whiskerLow),
            value6: formatScientific(violin.box.whiskerHigh),
          })}
        </title>
      </rect>,
    )
  })
  const heatmap = materialised.heatmap
  figure.heat?.forEach((cell) => {
    if (!heatmap) return
    const xIndex = heatmap.xLabels.indexOf(cell.x)
    const yIndex = (heatmap.yLabels ?? ['']).indexOf(cell.y)

    if (xIndex < 0 || yIndex < 0) return
    const index = yIndex * heatmap.xLabels.length + xIndex
    targets.push(
      <rect
        key={`hit-heat-${cell.x}-${cell.y}`}
        x={cell.rect.x}
        y={cell.rect.y}
        width={cell.rect.width}
        height={cell.rect.height}
        fill="transparent"
        className="cursor-pointer"
        onClick={() =>
          selectionProps.onSelect({
            seriesIdentifier: 'heatmap',
            index,
          })
        }
      >
        <title>{`${cell.x} × ${cell.y}: ${formatScientific(cell.value)}`}</title>
      </rect>,
    )
  })

  return targets
}

function handlePlotKeyDown(
  event: React.KeyboardEvent,
  materialised: MaterialisedChart,
  selectionProps: PlotSelectionProps,
) {
  const series = materialised.series.at(0)

  if (series === undefined || series.points.length === 0) return

  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  event.preventDefault()
  const current = selectionProps.selection

  const index =
    current?.seriesIdentifier === series.identifier ? current.index : 0

  const next =
    event.key === 'ArrowRight'
      ? Math.min(series.points.length - 1, index + 1)
      : Math.max(0, index - 1)

  selectionProps.onSelect({ seriesIdentifier: series.identifier, index: next })
}

function ChartLegend({
  series,
  firstLook,
}: {
  series: MaterialisedSeries[]
  firstLook?: boolean
}) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption">
      {series.map((s, i) => {
        const { marker, colour } = chartSeriesStyle(i, firstLook)

        return (
          <li key={s.identifier} className="flex items-center gap-1.5">
            <svg width={10} height={10} viewBox="0 0 10 10" aria-hidden="true">
              {marker === 'square' ? (
                <rect x={1.5} y={1.5} width={7} height={7} fill={colour} />
              ) : marker === 'triangle' ? (
                <polygon points="5,1 9.5,9 0.5,9" fill={colour} />
              ) : (
                <circle cx={5} cy={5} r={3.5} fill={colour} />
              )}
            </svg>
            <span>{s.label}</span>
          </li>
        )
      })}
    </ul>
  )
}

const chartHeadClass = 'bg-transparent text-fg-muted'

function ChartTableAlternative({
  materialised,
}: {
  materialised: MaterialisedChart
}) {
  const cols = [
    { key: 'series', label: t('data.chartRenderer.series') },
    { key: 'x', label: materialised.xLabel },
    { key: 'y', label: materialised.yLabel },
    { key: 'yError', label: t('data.chartRenderer.error') },
  ]

  const rows = materialised.series.flatMap((s) =>
    s.points.map((p, index) => ({
      key: `${s.identifier}-${index}`,
      series: s.label,
      x: p.x,
      y: p.y,
      yError: p.yError,
    })),
  )

  return (
    <details className="group mt-3">
      <summary className="cursor-pointer text-caption text-fg-muted">
        {t('data.chartRenderer.showDataTablePoints', { length: rows.length })}
      </summary>
      <TableBox className="mt-2">
        <Table>
          <TableHeader>
            <TableRow>
              {cols.map((c) => (
                <TableHead key={c.key} scope="col" className={chartHeadClass}>
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell>{r.series}</TableCell>
                <TableCell className="font-mono tabular-nums">
                  {formatScientific(r.x)}
                </TableCell>
                <TableCell className="font-mono tabular-nums">
                  {formatScientific(r.y)}
                </TableCell>
                <TableCell className="font-mono tabular-nums">
                  {formatScientific(r.yError ?? null)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
    </details>
  )
}

function HeatmapTableAlternative({
  heatmap,
  valueLabel,
  selection,
  onSelect,
}: {
  heatmap: HeatmapMatrix
  valueLabel: string
  selection: ChartSelection | null
  onSelect: (selection: ChartSelection | null) => void
}) {
  const cellByPosition = new Map(
    heatmap.cells.map((cell) => [`${cell.x},${cell.y}`, cell]),
  )

  const yLabels = heatmap.yLabels ?? ['']
  const cellCount = heatmap.cells.filter((cell) => cell.value !== null).length

  return (
    <details className="group mt-3">
      <summary className="cursor-pointer text-caption text-fg-muted">
        {t('data.chartRenderer.showDataTableCells', { cellCount })}
      </summary>
      <TableBox className="mt-2">
        <Table
          caption={t('data.chartRenderer.heatmapGridCells', {
            valueLabel,
            aggregate: heatmap.aggregate,
            length: heatmap.xLabels.length,
            length2: yLabels.length,
          })}
        >
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className={chartHeadClass} />
              {heatmap.xLabels.map((label) => (
                <TableHead key={label} scope="col" className={chartHeadClass}>
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {yLabels.map((yLabel, y) => (
              <TableRow key={yLabel}>
                <TableHead
                  scope="row"
                  className="h-[33px] border-b border-border-subtle bg-transparent text-fg-muted"
                >
                  {yLabel}
                </TableHead>
                {heatmap.xLabels.map((xLabel, x) => {
                  const cell = cellByPosition.get(`${x},${y}`)
                  const value = cell?.value ?? null
                  const index = y * heatmap.xLabels.length + x

                  const selected =
                    selection?.seriesIdentifier === 'heatmap' &&
                    selection.index === index

                  return (
                    <TableCell key={xLabel} className="p-0">
                      <button
                        type="button"
                        className={cn(
                          'm-0.5 min-w-14 rounded-sm px-2 py-1 font-mono tabular-nums transition-[outline]',
                          selected && 'outline outline-2 outline-foreground',
                        )}
                        onClick={() =>
                          onSelect(
                            selected
                              ? null
                              : { seriesIdentifier: 'heatmap', index },
                          )
                        }
                        aria-pressed={selected}
                        title={
                          cell
                            ? t('data.chartRenderer.rows', {
                                xLabel,
                                yLabel,
                                value: formatScientific(value),
                                count: cell.count,
                              })
                            : t('data.chartRenderer.noData', { xLabel, yLabel })
                        }
                      >
                        {value === null ? '—' : formatScientific(value)}
                      </button>
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
      <p className="mt-1 text-caption text-fg-muted">
        {t('data.chartRenderer.colourScale', {
          value: formatScientific(heatmap.min),
          value2: formatScientific(heatmap.max),
        })}
        {heatmap.aggregate !== 'count'
          ? t('data.chartRenderer.of', {
              aggregate: heatmap.aggregate,
              valueLabel,
            })
          : t('data.chartRenderer.rowCount')}
        .
      </p>
    </details>
  )
}

const NOTICE_TONE = {
  warning: 'warn',
  error: 'bad',
  muted: 'info',
} as const

function ChartStateMessage({
  children,
  tone,
}: {
  children: React.ReactNode
  tone: 'warning' | 'error' | 'muted'
}) {
  return (
    <Notice
      tone={NOTICE_TONE[tone]}
      icon={tone === 'muted' ? false : undefined}
      role={tone === 'error' ? 'alert' : 'status'}
      className="text-caption"
    >
      {children}
    </Notice>
  )
}

function describeSeries(materialised: MaterialisedChart): string {
  const parts = materialised.series.map((s) =>
    t('data.chartRenderer.seriesPoints', {
      label: s.label,
      count: s.points.length,
    }),
  )

  return t('data.chartRenderer.seriesSummary', {
    count: materialised.series.length,
    parts: parts.join('; '),
  })
}

function describeNoNumericValues(materialised: MaterialisedChart): string {
  const dropped = materialised.droppedPoints

  return t('data.chartRenderer.numericValuesPlot', {
    yLabel: materialised.yLabel,
    value:
      dropped > 0
        ? ` — ${t('data.chartRenderer.omittedMissingNonNumeric', { count: dropped })}`
        : '',
  })
}

function describeNoSeries(
  spec: ChartSpec | null,
  materialised: MaterialisedChart,
): string {
  if (!spec) return t('data.chartRenderer.chooseXYField')

  if (MEASURED_FIELD_TYPES.includes(spec.type))
    return describeNoNumericValues(materialised)

  return t('data.chartRenderer.plottablePointsAfterFiltering')
}

function describeState(
  materialised: MaterialisedChart,
  spec: ChartSpec | null = null,
): string {
  switch (materialised.state.kind) {
    case 'missing_dataset':
      return t('data.chartRenderer.datasetReferencedSelectDataset')
    case 'missing_field':
      if (spec?.type === 'heatmap' && materialised.state.fields.includes('x'))
        return t('data.chartRenderer.heatmapNeedsX')

      return t('data.chartRenderer.datasetMissingFieldS', {
        join: materialised.state.fields.join(', '),
      })
    case 'dataset_too_large':
      return t('data.chartRenderer.datasetHasRowsAbove', {
        rowCount: materialised.state.rowCount,
        limit: materialised.state.limit,
      })
    case 'empty_dataset':
      return t('data.chartRenderer.thereRowsPlotDataset')
    case 'log_scale_invalid':
      return t('data.chartRenderer.axisSetLogScale', {
        axis: materialised.state.axis,
        invalidCount: materialised.state.invalidCount,
      })
    case 'stale':
      return materialised.state.detail
    default:
      return ''
  }
}

function describeChart(
  spec: ChartSpec | null,
  materialised: MaterialisedChart,
  frozen: FrozenChart | null,
): string {
  const type = spec?.type ?? 'chart'
  const state = materialised.state

  if (state.kind !== 'ok')
    return t('data.chartRenderer.chartState', {
      type,
      state: describeState(materialised, spec),
    })
  const seriesPart = describeSeries(materialised)

  const provenancePart = frozen
    ? frozen.datasetProvenance
        .map((p) =>
          t('data.chartRenderer.frozenDataset', {
            id: p.datasetId.slice(0, 8),
            rows: t('common.counts.rows', { count: p.rowCount }),
            checksum: p.checksum.slice(0, 8),
          }),
        )
        .join(', ')
    : ''

  const frozenPart = frozen
    ? t('data.chartRenderer.frozenSnapshotTakenProvenance', {
        frozenAt: frozen.frozenAt,
        provenancePart,
      })
    : t('data.chartRenderer.liveReReadsCurrent')

  return t('data.chartRenderer.chartSummary', {
    type,
    yLabel: materialised.yLabel,
    xLabel: materialised.xLabel,
    series: seriesPart,
    source: frozenPart,
  })
}
