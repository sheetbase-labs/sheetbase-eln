import { flexRender } from '@tanstack/react-table'
import type { Row, RowData } from '@tanstack/react-table'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'
import type { ReactNode } from 'react'
import type { DataGridTableInstance } from '#/components/reui/data-grid/data-grid-features'
import { cn } from '#/lib/utils'
import { PHONE_ROW_CLASS } from './list'
import { isBand } from './registry-grid-data'
import { phoneSlots } from './phone-slots'
import { factOf, isEmptyValue, isShort } from './phone-facts'
import type { RegistryRow } from './registry-grid-data'

/** The facts this row has a value for, so a gap leaves no stray dot. */
function rowFacts<T extends RowData>(
  row: Row<DataGridFeatures, T>,
  facts: readonly string[],
): string[] {
  return facts.filter((id) => {
    const value = row.getValue(id)

    return !isEmptyValue(factOf.parse(value))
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
              data-phone-row
              // A row that opens nothing is not a button: its links still work.
              {...(onRowClick
                ? {
                    role: 'button',
                    tabIndex: 0,
                    'aria-pressed': row.getIsSelected(),
                    onClick: () => onRowClick(original),
                    onKeyDown: (event: React.KeyboardEvent) => {
                      if (event.key === 'Enter' || event.key === ' ')
                        onRowClick(original)
                    },
                  }
                : null)}
              className={cn(
                PHONE_ROW_CLASS,
                row.getIsSelected() && 'bg-selection',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-body font-medium [&_a]:text-fg [&_a]:no-underline!">
                  {cellOf(row, slots.name)}
                </span>
                {status ? (
                  <span className="shrink-0 text-label">{status}</span>
                ) : null}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 overflow-hidden text-label text-fg-muted [&_a]:text-fg-muted [&_a]:no-underline!">
                {slots.id ? (
                  <span className="mono shrink-0">{cellOf(row, slots.id)}</span>
                ) : null}
                {rowFacts(row, slots.facts).map((fact, index) => (
                  <span
                    key={fact}
                    // The ID and short facts (a kind, a status) stay whole; the long
                    // ones share what is left and end in an ellipsis when cut.
                    className={cn(
                      'flex items-center gap-1.5',
                      isShort(factOf.parse(row.getValue(fact)))
                        ? 'shrink-0'
                        : 'min-w-0',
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
