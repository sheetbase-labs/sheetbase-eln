import type { AxisScale, ChartSpec, LegendPosition } from '#/lib/chart-spec'

export type FigureAxis = 'x' | 'y'

function textOrUndefined(value: string): string | undefined {
  const trimmed = value.trim()

  return trimmed ? trimmed : undefined
}

export function parseRangeBound(value: string): number | undefined {
  const trimmed = value.trim()

  if (!trimmed) return undefined
  const parsed = Number(trimmed)

  return Number.isFinite(parsed) ? parsed : undefined
}

export function setAxisTitle(
  spec: ChartSpec,
  axis: FigureAxis,
  title: string,
): ChartSpec {
  return withAxis(spec, axis, { label: textOrUndefined(title) })
}

export function setAxisUnit(
  spec: ChartSpec,
  axis: FigureAxis,
  unit: string,
): ChartSpec {
  return withAxis(spec, axis, { unit: textOrUndefined(unit) })
}

export function setAxisBound(
  spec: ChartSpec,
  axis: FigureAxis,
  bound: 'min' | 'max',
  value: string,
): ChartSpec {
  return withAxis(spec, axis, { [bound]: parseRangeBound(value) })
}

export function setAxisScale(
  spec: ChartSpec,
  axis: FigureAxis,
  scale: AxisScale,
): ChartSpec {
  return withAxis(spec, axis, { scale })
}

export function axisRangeProblem(
  spec: ChartSpec,
  axis: FigureAxis,
): string | null {
  const { min, max, scale } = spec.display.axes[axis]

  if (min !== undefined && max !== undefined && min >= max)
    return 'The minimum must be below the maximum.'

  if (scale === 'log' && ((min ?? 1) <= 0 || (max ?? 1) <= 0))
    return 'A logarithmic axis needs a positive range.'

  return null
}

export function setLegendVisible(spec: ChartSpec, visible: boolean): ChartSpec {
  return {
    ...spec,
    display: {
      ...spec.display,
      legend: { ...spec.display.legend, visible },
    },
  }
}

export function setLegendPosition(
  spec: ChartSpec,
  position: LegendPosition,
): ChartSpec {
  return {
    ...spec,
    display: {
      ...spec.display,
      legend: { visible: position !== 'hidden', position },
    },
  }
}

export function setCaption(spec: ChartSpec, caption: string): ChartSpec {
  return {
    ...spec,
    display: { ...spec.display, caption: textOrUndefined(caption) },
  }
}

export function legendShown(spec: ChartSpec | null | undefined): boolean {
  const legend = spec?.display.legend

  return legend?.visible !== false && legend?.position !== 'hidden'
}

function withAxis(
  spec: ChartSpec,
  axis: FigureAxis,
  patch: Partial<ChartSpec['display']['axes']['x']>,
): ChartSpec {
  return {
    ...spec,
    display: {
      ...spec.display,
      axes: {
        ...spec.display.axes,
        [axis]: { ...spec.display.axes[axis], ...patch },
      },
    },
  }
}
