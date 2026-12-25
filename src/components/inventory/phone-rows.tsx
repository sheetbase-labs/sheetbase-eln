import { flexRender } from '@tanstack/react-table'
import type { Row, RowData } from '@tanstack/react-table'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'
import type { ReactNode } from 'react'
import type { DataGridTableInstance } from '#/components/reui/data-grid/data-grid-features'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '#/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { t } from '#/copy'
import { enterStaysInside } from '#/lib/row-control'
import { cn } from '#/lib/utils'
import { ACTION_STACK, PHONE_ROW_CLASS } from './list'
import { isBand } from './registry-grid-data'
import { phoneSlots } from './phone-slots'
import {
  factOf,
  isBareNumber,
  isEmptyValue,
  isShort,
  startsWithDate,
} from './phone-facts'
import type { RegistryRow } from './registry-grid-data'

const FIELD = 'input, select, textarea, [role=combobox]'

/**
 * One value on the second line of a phone row. Cells draw themselves, so what
 * they say is read from the screen: a dash or nothing leaves no gap, and a bare
 * number or a field to fill in gets its column's name.
 */
function Fact({
  id,
  label,
  asked = false,
  className,
  children,
}: {
  id: string
  label: string
  /** The list chose this fact, so a date in it says what it is the date of. */
  asked?: boolean
  className?: string
  children: ReactNode
}) {
  const value = useRef<HTMLSpanElement>(null)
  const [empty, setEmpty] = useState(false)
  const [named, setNamed] = useState(false)

  useLayoutEffect(() => {
    const el = value.current

    if (!el) return

    const text = el.textContent
    const field = el.querySelector(FIELD) !== null
    const drawn = field || el.querySelector('button, svg, img') !== null

    setEmpty(!drawn && isEmptyValue(text))
    setNamed(field || isBareNumber(text) || (asked && startsWithDate(text)))
  })

  return (
    <span
      data-fact={id}
      hidden={empty}
      className={cn(
        'min-w-0 items-center gap-1',
        empty ? 'hidden' : 'flex',
        className,
      )}
    >
      {named ? <span className="shrink-0">{label}</span> : null}
      <span ref={value} className="min-w-0 truncate">
        {children}
      </span>
    </span>
  )
}

/** A row's buttons: one stays as it is, more of them share a menu. */
function RowControls({ children }: { children: ReactNode }) {
  const root = useRef<HTMLSpanElement>(null)
  const [many, setMany] = useState(false)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    const count = root.current?.querySelectorAll('[data-slot=button]').length

    if (count !== undefined && count > 1) setMany(true)
  })

  if (!many)
    return (
      <span ref={root} className="flex shrink-0 items-center pr-4">
        {children}
      </span>
    )

  return (
    <span className="flex shrink-0 items-center pr-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              size="icon"
              variant="quiet"
              icon="more"
              aria-label={t('common.actions.more')}
            />
          }
        />
        <PopoverContent
          keepMounted
          align="end"
          className="min-w-[200px] p-1"
          aria-label={t('common.actions.more')}
          onClickCapture={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest('[data-slot=button]')
            )
              setOpen(false)
          }}
        >
          <div className={ACTION_STACK}>{children}</div>
        </PopoverContent>
      </Popover>
    </span>
  )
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
  all = false,
}: {
  table: DataGridTableInstance<RegistryRow<T>>
  label: string
  onRowClick?: (row: T) => void
  hiddenIds: ReadonlySet<string>
  /** Show every column: for a table whose rows open nothing. */
  all?: boolean
}) {
  const columns = table
    .getAllLeafColumns()
    .filter((c) => !hiddenIds.has(c.id))
    .map((c) => ({ id: c.id, meta: c.columnDef.meta }))

  const asked = new Set(
    columns.flatMap((c) => (c.meta?.phone === 'fact' ? [c.id] : [])),
  )

  const labels = new Map(
    columns.map(({ id, meta }) => [id, meta?.headerTitle ?? id]),
  )

  const rows = table.getRowModel().rows

  const sample = rows.filter((r) => !isBand(r.original)).slice(0, 25)

  const has = (columnId: string) =>
    sample.some((r) => {
      const value = r.getValue(columnId)

      return value !== undefined && value !== null && value !== ''
    })

  const slots = phoneSlots(columns, has, all)

  return (
    <ul
      aria-label={label}
      data-phone-rows
      className="m-0 list-none overflow-auto p-0"
    >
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
          <li
            key={row.id}
            className="flex border-b border-border-subtle last:border-b-0"
          >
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
                      if (enterStaysInside(event.target, event.currentTarget))
                        return

                      if (event.key === 'Enter' || event.key === ' ')
                        onRowClick(original)
                    },
                  }
                : null)}
              className={cn(
                PHONE_ROW_CLASS,
                'min-w-0 flex-1 border-b-0',
                !onRowClick &&
                  'cursor-default hover:bg-transparent active:bg-transparent',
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
              <span
                className={cn(
                  'flex min-w-0 items-center gap-1.5 text-label text-fg-muted [&_a]:text-fg-muted [&_a]:no-underline!',
                  all
                    ? 'flex-wrap gap-x-3 gap-y-0.5'
                    : "overflow-hidden [&>[data-fact]:has(~[data-fact]:not([hidden]))]:after:content-['·']",
                )}
              >
                {slots.id ? (
                  <Fact id={slots.id} label="" className="mono shrink-0">
                    {cellOf(row, slots.id)}
                  </Fact>
                ) : null}
                {slots.facts.map((fact) => (
                  <Fact
                    key={fact}
                    id={fact}
                    label={labels.get(fact) ?? fact}
                    asked={asked.has(fact)}
                    // Short facts (a kind, a date) stay whole; the long ones
                    // share what is left and end in an ellipsis when cut.
                    className={cn(
                      all && 'max-w-full',
                      !all &&
                        isShort(factOf.parse(row.getValue(fact))) &&
                        'shrink-0',
                    )}
                  >
                    {cellOf(row, fact)}
                  </Fact>
                ))}
              </span>
            </div>
            {slots.ticks.map((id) => (
              <span key={id} className="flex shrink-0 items-center pr-4">
                {cellOf(row, id)}
              </span>
            ))}
            {slots.controls.length > 0 ? (
              <RowControls>
                {slots.controls.map((id) => (
                  <span key={id} className="contents">
                    {cellOf(row, id)}
                  </span>
                ))}
              </RowControls>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
