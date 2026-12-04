import type { ChartColumn, ChartSpec } from './chart-spec'
import { chartUnitSymbol } from './chart-spec'

export function primaryChart(view: { charts: ChartSpec[] }): ChartSpec {
  return view.charts[0]
}

export const ANALYSIS_MAX_CHARTS = 8

const NUMERIC_TYPES = ['integer', 'decimal', 'quantity', 'number']

export function numericColumns(columns: readonly ChartColumn[]): ChartColumn[] {
  return columns.filter((c) => NUMERIC_TYPES.includes(c.logicalType))
}

export function axisTitle(column: ChartColumn): string {
  const unit = chartUnitSymbol(column.unit)

  return unit ? `${column.label} (${unit})` : column.label
}

export function chartTitle(spec: ChartSpec): string {
  return spec.display.axes.y.label ?? 'Chart'
}

export function withYColumn(spec: ChartSpec, column: ChartColumn): ChartSpec {
  const unit = chartUnitSymbol(column.unit)

  return {
    ...spec,
    fields: { ...spec.fields, y: { fieldId: column.id } },
    display: {
      ...spec.display,
      axes: {
        ...spec.display.axes,
        y: { ...spec.display.axes.y, label: axisTitle(column), unit },
      },
    },
    overlays: { ...spec.overlays, references: [] },
  }
}

export function nextChart(
  charts: readonly ChartSpec[],
  columns: readonly ChartColumn[],
): ChartSpec | null {
  const used = new Set(charts.map((c) => c.fields.y.fieldId))
  const x = charts.at(0)?.fields.x?.fieldId

  if (x) used.add(x)
  const free = numericColumns(columns).find((c) => !used.has(c.id))

  return free && charts[0] ? withYColumn(charts[0], free) : null
}
