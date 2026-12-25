import { useMemo } from 'react'

import { RegistryGrid, gridHeight } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'

export interface StatColumn<T> {
  id: string
  header: string

  value: (row: T) => string | number

  /** Draws the value another way; it still sorts and copies as `value`. */
  cell?: (row: T) => React.ReactNode

  text?: boolean

  strong?: boolean

  sortBy?: (row: T) => string | number | null

  tone?: (row: T) => string | undefined
}

export function StatGrid<T>({
  label,
  rows,
  columns,
  getRowId,
  maxHeight,
  bare = false,
}: {
  bare?: boolean
  label: string
  rows: readonly T[]
  columns: readonly StatColumn<T>[]
  getRowId: (row: T, index: number) => string

  maxHeight?: number
}) {
  const keyed = useMemo(
    () => rows.map((row, index) => ({ row, key: getRowId(row, index) })),

    [rows, getRowId],
  )

  type Keyed = (typeof keyed)[number]

  const defs = columns.map((column, position): RegistryColumn<Keyed> => ({
    id: column.id,
    header: column.header,
    accessorFn: (entry: Keyed) => (column.sortBy ?? column.value)(entry.row),
    enableHiding: position !== 0,
    meta: column.text
      ? undefined
      : { headerClassName: 'text-right', cellClassName: 'text-right' },
    cell: ({ row }) => {
      const shown =
        column.cell?.(row.original.row) ?? column.value(row.original.row)

      const tone = column.tone?.(row.original.row)

      if (tone) return <span className={tone}>{shown}</span>

      return column.strong ? (
        <span className="font-medium text-fg">{shown}</span>
      ) : column.text ? (
        shown
      ) : (
        <span className="num">{shown}</span>
      )
    },
  }))

  return (
    <div
      className={bare ? 'overflow-hidden' : 'overflow-hidden rounded-md border'}
      style={{
        height: gridHeight(keyed.length, maxHeight ?? Number.POSITIVE_INFINITY),
      }}
    >
      <RegistryGrid
        phoneRows={false}
        label={label}
        rows={keyed}
        columns={defs}
        getRowId={(entry) => entry.key}
        selectable={false}
      />
    </div>
  )
}
