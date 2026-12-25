import { useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { functionalUpdate } from '@tanstack/react-table'
import { z } from 'zod'
import type {
  ColumnDef,
  OnChangeFn,
  RowData,
  RowSelectionState,
} from '@tanstack/react-table'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'

export type RegistryColumn<T extends RowData> = ColumnDef<DataGridFeatures, T>

export interface BandRow {
  readonly __band: string
  readonly __count?: number
  readonly __action?: ReactNode

  readonly __lead?: ReactNode
  readonly id: string
}

export type RegistryRow<T> = T | BandRow

export function bandRow(
  label: string,
  count?: number,
  action?: ReactNode,
  lead?: ReactNode,
): BandRow {
  return {
    __band: label,
    __count: count,
    __action: action,
    __lead: lead,
    id: `band:${label}`,
  }
}

export function isBand<T extends RowData>(row: RegistryRow<T>): row is BandRow {
  return '__band' in row
}

export function rightAligned<T extends RowData>(): Pick<
  RegistryColumn<T>,
  'meta'
> {
  return {
    meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
  }
}

export function useRowFocus(
  selectedId: string | null,
  setSelectedId: (id: string | null) => void,
) {
  const rowSelection = useMemo<RowSelectionState>(
    () => (selectedId ? { [selectedId]: true } : {}),
    [selectedId],
  )

  const onRowSelectionChange = useCallback<OnChangeFn<RowSelectionState>>(
    (next) => {
      const value = functionalUpdate(next, rowSelection)
      const ids = Object.keys(value)
      const turnedOn = ids.find((id) => !Object.hasOwn(rowSelection, id))
      setSelectedId(turnedOn ?? ids.at(-1) ?? null)
    },
    [rowSelection, setSelectedId],
  )

  return { rowSelection, onRowSelectionChange }
}

const comparable = z.unknown()

type Comparable = z.infer<typeof comparable>

const nativeNumber = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
])

function comparableText(value: Comparable): string {
  if (value === null || value === undefined) return ''

  const text = z.string().safeParse(value)

  if (text.success) return text.data

  const number = nativeNumber.safeParse(value)

  if (number.success) return String(number.data)

  const flag = z.boolean().safeParse(value)

  if (flag.success) return String(flag.data)

  const whole = z.bigint().safeParse(value)

  if (whole.success) return String(whole.data)

  const symbol = z.symbol().safeParse(value)

  if (symbol.success) return String(symbol.data)

  if (value instanceof Object) {
    // SAFETY: native comparison stringifies objects through their own
    // toString, preserving custom coercion and its exceptions.
    return (value as { toString: () => string }).toString()
  }

  return ''
}

export function compareCells(a: Comparable, b: Comparable): number {
  const left = nativeNumber.safeParse(a)
  const right = nativeNumber.safeParse(b)

  if (left.success && right.success) return left.data - right.data

  return comparableText(a).localeCompare(comparableText(b), 'en-GB', {
    numeric: true,
    sensitivity: 'base',
  })
}

export function gridHeight(count: number, max: number, rowHeight = 33): number {
  return Math.min(max, 31 + count * rowHeight + 14)
}

/** Rows below this are too few to say a column carries nothing. */
const UNIFORM_MIN_ROWS = 3

const cellScalar = z.union([z.string(), z.number(), z.boolean()])

function cellText<T extends RowData>(
  column: RegistryColumn<T>,
  row: T,
): string {
  if ('accessorFn' in column)
    return String(cellScalar.safeParse(column.accessorFn(row, 0)).data ?? '')

  if ('accessorKey' in column) {
    const key = String(column.accessorKey)

    return String(
      cellScalar.safeParse(
        Object.entries(row).find(([name]) => name === key)?.[1],
      ).data ?? '',
    )
  }

  return ''
}

function isBlank<T extends RowData>(
  column: RegistryColumn<T>,
  row: T,
): boolean {
  const value =
    'accessorFn' in column
      ? column.accessorFn(row, 0)
      : Object.entries(row).find(
          ([name]) =>
            name === String('accessorKey' in column && column.accessorKey),
        )?.[1]

  return value === undefined || value === null || value === ''
}

/**
 * Columns that opted in with `meta.hideWhenUniform` and show one and the same
 * value on every row (an Owner that is always you, a Type that is always
 * "Experiment"). They would only take the width the names need.
 */
export function uniformColumnIds<T extends RowData>(
  columns: readonly RegistryColumn<T>[],
  rows: readonly RegistryRow<T>[],
): string[] {
  const data = rows.filter((row): row is T => !isBand(row))

  if (data.length < UNIFORM_MIN_ROWS) return []

  return columns.flatMap((column, index) => {
    if (!column.id) return []

    const rule = column.meta?.hideWhenUniform

    if (!rule) {
      // A column that is empty on every row says nothing, whatever it is.
      // The first two columns (ID and name), status and actions stay.
      const hasValue = 'accessorFn' in column || 'accessorKey' in column

      const keeps =
        index < 2 ||
        column.enableHiding === false ||
        ['status', 'actions', 'menu'].includes(column.id) ||
        column.id.startsWith('__')

      if (!hasValue || keeps) return []

      return data.every((row) => isBlank(column, row)) ? [column.id] : []
    }

    const read = (row: T) =>
      rule === true ? cellText(column, row) : String(rule(row) ?? '')

    const first = read(data[0])

    return data.every((row) => read(row) === first) ? [column.id] : []
  })
}

/** Average width of one character in the list's text, in pixels. */
const CHAR_PX = 6.8

/** Cell padding plus room for an icon or avatar beside the text. */
const CELL_PAD_PX = 44

const MAX_FIT_PX = 260

/** The most a column of long text takes, however much room there is. */
const FULL_MAX_PX = 480

const SAMPLE_ROWS = 200

const ISO_TIME = /^\d{4}-\d\d-\d\d(?:T|$)/

/** Stored timestamps show as a short date, so they count as one. */
function shownLength(text: string) {
  return ISO_TIME.test(text) ? 12 : text.length
}

/**
 * Widens columns that would cut their own text while another column has
 * room to spare. A column keeps the width its list gave it unless the
 * longest value in view needs more; the grow column takes what is left.
 * Never narrows, so a list that sized a column on purpose keeps it.
 */
export function sizedFromContent<T extends RowData>(
  columns: readonly RegistryColumn<T>[],
  rows: readonly RegistryRow<T>[],
): RegistryColumn<T>[] {
  const data = rows
    .filter((row): row is T => !isBand(row))
    .slice(0, SAMPLE_ROWS)

  return columns.map((column) => {
    const hasValue = 'accessorFn' in column || 'accessorKey' in column

    if (!hasValue) return column

    const head = z.string().safeParse(column.header).data?.length ?? 0

    const longest = data.reduce((most, row) => {
      const text =
        'accessorFn' in column ? column.accessorFn(row, 0) : undefined

      const scalar = cellScalar.safeParse(text)

      return scalar.success
        ? Math.max(most, shownLength(String(scalar.data)))
        : most
    }, 0)

    const full = Math.ceil(Math.max(longest, head) * CHAR_PX + CELL_PAD_PX)

    const fullSize = Math.min(FULL_MAX_PX, full)
    const meta = { ...column.meta, fullSize }

    if (column.meta?.grow || column.meta?.keepSize) return { ...column, meta }

    const need = Math.min(MAX_FIT_PX, full)

    // A column that gave no width takes what its content needs (the grid's
    // 150 px default is what pushed Lot, Stock and Location out). One that
    // gave a width keeps it unless its longest value needs more.
    return { ...column, meta, size: Math.max(column.size ?? 0, need) }
  })
}
