import { flexRender } from '@tanstack/react-table'
import type { Row, RowData } from '@tanstack/react-table'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'
import type { ReactNode } from 'react'
import type { DataGridTableInstance } from '#/components/reui/data-grid/data-grid-features'
import { cn } from '#/lib/utils'
import { isBand } from './registry-grid-data'
import type { RegistryRow } from './registry-grid-data'

/** Columns that never go on a phone row: tick boxes and row actions. */
const SKIP = new Set(['__bulk', 'actions', 'menu'])

const STATUS_IDS = ['status', 'state', 'lifecycle']

/** How many facts follow the ID on the second line. */
const FACTS = 2

type Slots = {
  id?: string
  name?: string
  status?: string
  facts: string[]
}

/**
 * Which column plays which part on a phone row. The first column is the ID,
 * the column marked `grow` (or else the second) is the name, a column called
 * status is the status, and the next columns that have something to say are
 * the facts. Lists do not describe a phone layout; they get it from this.
 */
export function phoneSlots(
  columns: readonly { id: string; meta?: { grow?: boolean } }[],
  has: (columnId: string) => boolean,
): Slots {
  const ids = columns.filter((c) => !SKIP.has(c.id))
  const status = ids.find((c) => STATUS_IDS.includes(c.id))?.id
  const first = ids.at(0)?.id
  const name = (ids.find((c) => c.meta?.grow) ?? ids.at(1) ?? ids.at(0))?.id

  const id = first && first !== name ? first : undefined

  const facts = ids
    .flatMap((c) =>
      c.id !== id && c.id !== name && c.id !== status && has(c.id)
        ? [c.id]
        : [],
    )
    .slice(0, FACTS)

  return { id, name, status, facts }
}

/** The facts this row has a value for, so a gap leaves no stray dot. */
function rowFacts<T extends RowData>(
  row: Row<DataGridFeatures, T>,
  facts: readonly string[],
): string[] {
  return facts.filter((id) => {
    const value = row.getValue(id)

    return value !== undefined && value !== null && value !== ''
  })
}

function cellOf<T extends RowData>(
  row: Row<DataGridFeatures, T>,
  id: string | undefined,
): ReactNode {
  const cell = row.getAllCells().find((c) => c.column.id === id)

  return cell ? flexRender(cell.column.columnDef.cell, cell.getContext()) : null
}

/**
 * The phone version of a list: two lines per row, name and status above, ID
 * and two facts below. Built from the same columns as the table, so a list
 * gets it without describing it.
 */
export function PhoneRows<T extends RowData>({
  table,
  label,
  onRowClick,
  hiddenIds,
}: {
  table: DataGridTableInstance<RegistryRow<T>>
  label: string
  onRowClick?: (row: T) => void
  hiddenIds: ReadonlySet<string>
}) {
  const columns = table
    .getAllLeafColumns()
    .filter((c) => !hiddenIds.has(c.id))
    .map((c) => ({ id: c.id, meta: c.columnDef.meta }))

  const rows = table.getRowModel().rows

  const sample = rows.filter((r) => !isBand(r.original)).slice(0, 25)

  const has = (columnId: string) =>
    sample.some((r) => {
      const value = r.getValue(columnId)

      return value !== undefined && value !== null && value !== ''
    })

  const slots = phoneSlots(columns, has)

  return (
    <ul aria-label={label} className="m-0 list-none overflow-auto p-0">
      {rows.map((row) => {
        const original = row.original

        if (isBand(original)) {
          return (
            <li
              key={row.id}
              className="flex h-7 items-center gap-1.5 bg-surface-muted px-3 text-label font-medium text-fg-muted"
            >
              {original.__lead}
              {original.__band}
              {original.__count !== undefined ? (
                <span className="num font-normal">{original.__count}</span>
              ) : null}
            </li>
          )
        }

        const status = cellOf(row, slots.status)

        return (
          <li key={row.id}>
            <div
              role="button"
              tabIndex={0}
              data-phone-row
              aria-pressed={row.getIsSelected()}
              onClick={() => onRowClick?.(original)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onRowClick?.(original)
              }}
              className={cn(
                'flex min-h-[52px] w-full cursor-pointer flex-col justify-center gap-0.5 border-b border-border-subtle px-3 py-1.5 text-left',
                'active:bg-nav-selected',
                row.getIsSelected() && 'bg-selection',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-body font-medium [&_a]:text-fg [&_a]:no-underline">
                  {cellOf(row, slots.name)}
                </span>
                {status ? (
                  <span className="shrink-0 text-label">{status}</span>
                ) : null}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 truncate text-label text-fg-muted [&_a]:text-fg-muted [&_a]:no-underline">
                {slots.id ? (
                  <span className="mono shrink-0">{cellOf(row, slots.id)}</span>
                ) : null}
                {rowFacts(row, slots.facts).map((fact, index, shown) => (
                  <span
                    key={fact}
                    // The ID and the first fact (the type) stay whole; the
                    // last fact gives way.
                    className={cn(
                      'flex items-center gap-1.5',
                      index > 0 && index === shown.length - 1
                        ? 'min-w-0'
                        : 'shrink-0',
                    )}
                  >
                    {slots.id || index > 0 ? <span aria-hidden>·</span> : null}
                    <span className="min-w-0 truncate">
                      {cellOf(row, fact)}
                    </span>
                  </span>
                ))}
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
