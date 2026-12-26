import { formatCount } from './format-numbers'
import { dateTimeFormat } from './intl-cache'

export type DataGridScalar = string | number | boolean

export type DataGridValue = DataGridScalar | Date | null | undefined

export type DataGridFilterOperator =
  | 'eq'
  | 'contains'
  | 'neq'
  | 'startsWith'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'between'
  | 'in'
  | 'notIn'
  | 'isNull'
  | 'isNotNull'

export interface DataGridFilterValue {
  fieldId: string
  operator: DataGridFilterOperator
  values: DataGridScalar[]
}

export type DataGridValueFormat =
  | { kind: 'text' }
  | { kind: 'scientific'; unit?: string }
  | { kind: 'date'; dateStyle?: 'short' | 'medium' | 'long' }

export function formatDataGridValue(
  value: DataGridValue,
  format: DataGridValueFormat = { kind: 'text' },
): string {
  if (value === null || value === undefined || value === '') return '—'

  if (format.kind === 'scientific') {
    const numeric = Number(value)

    const rendered = Number.isFinite(numeric)
      ? formatCount(numeric)
      : String(value)

    return format.unit ? `${rendered} ${format.unit}` : rendered
  }

  if (format.kind === 'date') {
    const date = value instanceof Date ? value : new Date(String(value))

    if (Number.isNaN(date.getTime())) return String(value)

    return dateTimeFormat('en-GB', {
      dateStyle: format.dateStyle ?? 'medium',
    }).format(date)
  }

  return String(value)
}

/** The least width a name column keeps before the table scrolls. */
export const GROW_MIN_PX = 224

export interface FixedColumn {
  id: string
  size: number
  grow?: boolean
  /** The width that shows its longest value whole. */
  fullSize?: number
}

/** The last column in view also keeps its text clear of the list's edge. */
const EDGE_PX = 14

function withEdge(columns: readonly FixedColumn[]): readonly FixedColumn[] {
  return columns.map((column, index) =>
    index === columns.length - 1
      ? {
          ...column,
          size: Math.max(
            column.size,
            Math.min(column.size, column.fullSize ?? 0) + EDGE_PX,
          ),
        }
      : column,
  )
}

/**
 * Column widths for a table that fills its pane. Every column has its own
 * width; what the pane has left once the name column can show its text goes to
 * the columns whose text is still cut, in step with how much each is missing.
 * The name column takes the rest, so the table always reaches the edge.
 *
 * `cqw` is the pane's own width, so a resize needs no measuring.
 */
export function fixedWidths(
  visible: readonly FixedColumn[],
): ReadonlyMap<string, string | number> {
  const columns = withEdge(visible)

  const name = columns.find((column) => column.grow)

  const missing = (column: FixedColumn) =>
    column.grow ? 0 : Math.max(0, (column.fullSize ?? 0) - column.size)

  const taken = columns.reduce(
    (sum, column) =>
      sum +
      (column.grow ? Math.max(GROW_MIN_PX, column.fullSize ?? 0) : column.size),
    0,
  )

  const short = columns.reduce((sum, column) => sum + missing(column), 0)

  return new Map(
    columns.map((column): [string, string | number] => {
      if (column.grow) return [column.id, '100%']

      const more = missing(column)

      if (!name || more === 0) return [column.id, column.size]

      const share = (more / short).toFixed(4)

      return [
        column.id,
        `calc(${column.size}px + clamp(0px, (100cqw - ${taken}px) * ${share}, ${more}px))`,
      ]
    }),
  )
}
