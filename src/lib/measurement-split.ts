import { chartStringParameter, toNumber } from '#/lib/chart-spec'
import type { ChartRow, ChartSpec, ChartValue } from '#/lib/chart-spec'

// A results table often holds several measurements in one number column, with a
// text column that names them ("Viability", "Turbidity") and often a unit
// column. Drawn together they share an axis that fits none of them, so a chart
// of such a table shows one measurement at a time.

interface SplitColumn {
  id: string
  label: string
  logicalType: string
}

export interface MeasurementGroup {
  value: string
  count: number
  unit: string | null
  /** How many different values it has: one alone draws a flat line. */
  distinct: number
}

export interface MeasurementSplit {
  columnId: string
  columnLabel: string
  groups: MeasurementGroup[]
}

const MAX_GROUPS = 40

// Groups this far apart leave all but the largest flat against the axis.
const SCALE_GAP = 1000

function textOf(value: ChartValue): string | null {
  const text = chartStringParameter(value)

  return text.trim() === '' ? null : text
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)

  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function rowsByText(rows: readonly ChartRow[], columnId: string) {
  const groups = new Map<string, ChartRow[]>()

  for (const row of rows) {
    const value = textOf(row[columnId])

    if (value === null) return null
    const group = groups.get(value)

    if (group) group.push(row)
    else groups.set(value, [row])
  }

  return groups
}

/** The unit every row of a group has, or null where they differ or are blank. */
function groupUnit(
  rows: readonly ChartRow[],
  unitColumn: SplitColumn | undefined,
): string | null {
  if (!unitColumn) return null
  const units = new Set(rows.map((row) => textOf(row[unitColumn.id])))
  const [unit] = units

  return units.size === 1 && unit ? unit : null
}

function scalesApart(groups: Iterable<ChartRow[]>, valueColumnId: string) {
  const sizes = Array.from(groups, (rows) =>
    median(
      rows.flatMap((row) => {
        const value = toNumber(row[valueColumnId])

        return value === null ? [] : [Math.abs(value)]
      }),
    ),
  ).filter((size) => size > 0)

  return (
    sizes.length > 1 && Math.max(...sizes) / Math.min(...sizes) >= SCALE_GAP
  )
}

/**
 * The column that names what each row measured, where the values of its groups
 * can't share an axis: they have different units, or sit a thousandfold apart.
 */
export function measurementSplit(
  columns: readonly SplitColumn[],
  rows: readonly ChartRow[],
  valueColumnId: string,
): MeasurementSplit | null {
  if (rows.length < 4) return null

  const unitColumn = columns.find(
    (column) =>
      column.logicalType === 'text' && /^units?$/i.test(column.label.trim()),
  )

  for (const column of columns) {
    if (column.logicalType !== 'text' || column === unitColumn) continue
    const groups = rowsByText(rows, column.id)

    if (!groups || groups.size < 2 || groups.size > MAX_GROUPS) continue

    // A label that is different on nearly every row names the row, not what
    // was measured.
    if (groups.size * 2 > rows.length) continue

    const found = Array.from(groups, ([value, own]) => ({
      value,
      count: own.length,
      unit: groupUnit(own, unitColumn),
      distinct: new Set(own.map((row) => toNumber(row[valueColumnId]))).size,
    }))

    const units = new Set(found.map((group) => group.unit))
    const ownUnits = units.size > 1 && !units.has(null)

    if (ownUnits || scalesApart(groups.values(), valueColumnId))
      return {
        columnId: column.id,
        columnLabel: column.label,
        groups: found,
      }
  }

  return null
}

/** The measurement a chart shows now, or null while it shows all of them. */
export function shownMeasurement(
  spec: ChartSpec,
  split: MeasurementSplit,
): MeasurementGroup | null {
  const filter = spec.filters.find(
    (candidate) =>
      candidate.fieldId === split.columnId && candidate.op === 'eq',
  )

  return split.groups.find((group) => group.value === filter?.value) ?? null
}

/** Shows one measurement, named with its unit on the axis; null shows all. */
export function showMeasurement(
  spec: ChartSpec,
  split: MeasurementSplit,
  value: string | null,
  valueLabel: string,
): ChartSpec {
  const group = split.groups.find((candidate) => candidate.value === value)

  const others = spec.filters.filter(
    (filter) => filter.fieldId !== split.columnId,
  )

  // A histogram counts on Y, so the measured value is named on X.
  const axis = spec.type === 'histogram' ? 'x' : 'y'

  return {
    ...spec,
    filters: group
      ? [{ fieldId: split.columnId, op: 'eq', value: group.value }, ...others]
      : others,
    display: {
      ...spec.display,
      axes: {
        ...spec.display.axes,
        [axis]: {
          ...spec.display.axes[axis],
          label: group?.value ?? valueLabel,
          unit: group?.unit ?? undefined,
        },
      },
    },
  }
}

/** The measurement to open on: one that varies, then the one with most rows. */
export function openingMeasurement(split: MeasurementSplit): string {
  const varied = split.groups.filter((group) => group.distinct > 1)

  return (varied.length ? varied : split.groups).reduce((best, group) =>
    group.count > best.count ? group : best,
  ).value
}
