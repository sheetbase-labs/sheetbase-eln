import { use, useMemo, useState } from 'react'
import { z } from 'zod'
import type { Row, RowData } from '@tanstack/react-table'

import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { t } from '#/copy'
import { useLocalListView } from '#/lib/list-views'
import type { ListView } from '#/lib/list-views'
import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'
import { ToolbarTight } from './quick-filter-room'
import { bandRow, compareCells } from './registry-grid-data'
import type { RegistryColumn, RegistryRow } from './registry-grid-data'

export interface ArrangeOption {
  value: string
  label: string
}

const MAX_GROUPS = 12

const PHONE_ICON_TRIGGER = {
  variant: 'quiet',
  size: 'sm',
  className: 'max-md:size-10 max-md:px-0',
} as const

const MAX_GROUP_LABEL = 32

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/

type CellText =
  | string
  | number
  | boolean
  | bigint
  | Date
  | null
  | undefined
  | readonly CellText[]

type Accessor<T> = (row: T, index: number) => CellText

function asCellText<T>(value: T): CellText {
  const text = z.string().safeParse(value)

  if (text.success) return text.data

  const number = z.number().safeParse(value)

  if (number.success) return number.data

  const flag = z.boolean().safeParse(value)

  if (flag.success) return flag.data

  const whole = z.bigint().safeParse(value)

  if (whole.success) return whole.data

  if (value instanceof Date) return value

  const items = z.array(z.unknown()).safeParse(value)

  if (items.success) return items.data.map(asCellText)

  return undefined
}

function readKey<T extends RowData>(row: T, key: string): CellText {
  const record = z.record(z.string(), z.unknown()).safeParse(row)

  return asCellText(record.success ? record.data[key] : undefined)
}

function accessorOf<T extends RowData>(
  column: RegistryColumn<T>,
): Accessor<T> | undefined {
  if ('accessorFn' in column)
    return (row, index) => asCellText(column.accessorFn(row, index))

  if ('accessorKey' in column) {
    const key = String(column.accessorKey)

    return (row) => readKey(row, key)
  }

  return undefined
}

function headerOf<T extends RowData>(
  column: RegistryColumn<T>,
): string | undefined {
  const header = column.header

  if (header !== undefined && !(header instanceof Function))
    return String(header)

  return column.meta?.headerTitle
}

function textOf(value: CellText): string | undefined {
  if (value === null || value === undefined) return undefined

  if (value instanceof Array)
    return textOf(value.map((item) => textOf(item) ?? '').join(', '))

  if (value instanceof Date) return value.toISOString()

  const text = String(value).trim()

  return text === '' ? undefined : text
}

function isMeasure(value: CellText): boolean {
  if (value instanceof Date) return true

  const number = z.number().safeParse(value)

  if (number.success) return true

  const text = textOf(value)

  return text !== undefined && ISO_DATE.test(text)
}

interface ArrangeColumn<T extends RowData> {
  id: string
  label: string
  read: Accessor<T>
  column: RegistryColumn<T>
}

function arrangeColumns<T extends RowData>(
  columns: readonly RegistryColumn<T>[],
): ArrangeColumn<T>[] {
  return columns.flatMap((column) => {
    const read = accessorOf(column)
    const label = headerOf(column)
    const id = column.id

    if (!read || !label || !id || column.enableSorting === false) return []

    return [{ id, label, read, column }]
  })
}

function groupColumns<T extends RowData>(
  candidates: readonly ArrangeColumn<T>[],
  columns: readonly RegistryColumn<T>[],
  rows: readonly T[],
): ArrangeColumn<T>[] {
  const identity = new Set(columns.slice(0, 2).map((c) => c.id))

  return candidates.filter(({ id, read }) => {
    if (identity.has(id) || rows.length === 0) return false
    const values = rows.map((row, index) => read(row, index))

    if (values.some(isMeasure)) return false
    const texts = values.flatMap((value) => textOf(value) ?? [])

    if (texts.length === 0) return false
    const distinct = new Set(texts)
    const length = texts.reduce((sum, text) => sum + text.length, 0)

    return (
      distinct.size <= MAX_GROUPS &&
      length / texts.length <= MAX_GROUP_LABEL &&
      (distinct.size < texts.length || rows.length <= MAX_GROUPS)
    )
  })
}

interface SortableRow<T> {
  original: T
  index: number
  getValue: (columnId: string) => void
}

function sortRow<T extends RowData>(
  original: T,
  index: number,
  read: Accessor<T>,
): Row<DataGridFeatures, T> {
  const partial: SortableRow<T> = {
    original,
    index,
    getValue: (_columnId) => read(original, index),
  }

  // SAFETY: A column's sortFn reads only `original`, `index` and `getValue`.
  return partial as Row<DataGridFeatures, T>
}

function comparer<T extends RowData>(
  { id, read, column }: ArrangeColumn<T>,
  desc: boolean,
): (a: [T, number], b: [T, number]) => number {
  const own = column.sortFn instanceof Function ? column.sortFn : undefined

  return ([a, ia], [b, ib]) => {
    const order = own
      ? own(sortRow(a, ia, read), sortRow(b, ib, read), id)
      : compareCells(read(a, ia), read(b, ib))

    return desc ? -order : order
  }
}

export interface ListArrange<T extends RowData> {
  sort: {
    options: ArrangeOption[]
    value: string | undefined
    desc: boolean
    onChange: (value: string | undefined, desc?: boolean) => void
  }
  group: {
    options: ArrangeOption[]
    value: string | undefined
    onChange: (value: string | undefined) => void
  }

  rows: RegistryRow<T>[]

  view: ListView

  grid: {
    rows: RegistryRow<T>[]
    view: ListView
    stableWidths: true
    keepColumns: readonly string[]
    groupedBy?: string
  }
}

const KEEP = ['status', 'owner', 'updated', 'updatedAt'] as const

export function useListArrange<T extends RowData>({
  rows,
  columns,
  view: remembered,
  defaultGroup,
}: {
  rows: readonly T[]
  columns: readonly RegistryColumn<T>[]
  view?: ListView
  /** A column id to group by until the person picks another (or none). */
  defaultGroup?: string
}): ListArrange<T> {
  const visit = useLocalListView()
  const view = remembered ?? visit
  const [groupId, setGroupId] = useState<string | undefined>(defaultGroup)

  const sortable = useMemo(() => arrangeColumns(columns), [columns])

  const groupable = useMemo(
    () => groupColumns(sortable, columns, rows),
    [sortable, columns, rows],
  )

  const sorted = view.sorting.at(0)
  const sortBy = sortable.find((c) => c.id === sorted?.id)
  const groupBy = groupable.find((c) => c.id === groupId)
  const desc = sorted?.desc === true

  const arranged = useMemo((): RegistryRow<T>[] => {
    if (!groupBy) return [...rows]

    const groups = new Map<string, [T, number][]>()

    rows.forEach((row, index) => {
      const key = textOf(groupBy.read(row, index)) ?? ''
      const members = groups.get(key)

      if (members) members.push([row, index])
      else groups.set(key, [[row, index]])
    })

    const order = sortBy ? comparer(sortBy, desc) : undefined

    const none = t('common.list.notSet', {
      column: groupBy.label.toLowerCase(),
    })

    return [...groups].flatMap(([key, members]) => [
      bandRow(key || none, members.length),
      ...(order ? [...members].sort(order) : members).map(([row]) => row),
    ])
  }, [rows, groupBy, sortBy, desc])

  return {
    sort: {
      options: sortable.map(({ id, label }) => ({ value: id, label })),
      value: sortBy?.id,
      desc,
      onChange: (value, nextDesc) => {
        if (!value) {
          view.setSorting([])

          return
        }

        const column = sortable.find((c) => c.id === value)

        const first = rows.find((row, index) =>
          textOf(column?.read(row, index)),
        )

        const measure =
          column && first !== undefined
            ? isMeasure(column.read(first, rows.indexOf(first)))
            : false

        view.setSorting([{ id: value, desc: nextDesc ?? measure }])
      },
    },
    group: {
      options: groupable.map(({ id, label }) => ({ value: id, label })),
      value: groupBy?.id,
      onChange: setGroupId,
    },
    rows: arranged,
    view,
    grid: {
      rows: arranged,
      view,
      stableWidths: true,
      keepColumns: KEEP,
      groupedBy: groupBy?.id,
    },
  }
}

function MenuItem({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <DropdownMenuItem
      icon={on ? 'check' : undefined}
      className={on ? '' : 'pl-[30px]'}
      onClick={onClick}
    >
      {children}
    </DropdownMenuItem>
  )
}

/** What a menu is set to always shows; its bare name gives way to an icon. */
function ArrangeLabel({
  icon,
  label,
  chosen,
}: {
  icon: IconName
  label: string
  chosen: string | undefined
}) {
  const small = use(ToolbarTight) && !chosen

  return (
    <>
      <Icon name={icon} size={14} className={small ? undefined : 'md:hidden'} />
      <span className={small ? 'sr-only' : 'max-md:sr-only'}>
        {chosen ?? label}
      </span>
      {small ? null : (
        <Icon name="chevronDown" size={10} className="max-md:hidden" />
      )}
    </>
  )
}

export function SortMenu({
  options,
  value,
  desc = false,
  onChange,
  listOrder = false,
}: {
  options: readonly ArrangeOption[]
  value: string | undefined
  desc?: boolean
  onChange: (value: string | undefined, desc?: boolean) => void

  listOrder?: boolean
}) {
  if (options.length === 0) return null
  const current = options.find((o) => o.value === value)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button {...PHONE_ICON_TRIGGER} />}>
        <ArrangeLabel
          icon="arrowUpDown"
          label={t('common.list.sort')}
          chosen={current && t('common.list.sortBy', { by: current.label })}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-[360px] w-[200px] overflow-auto">
        {listOrder ? (
          <MenuItem on={!current} onClick={() => onChange(undefined)}>
            {t('common.list.listOrder')}
          </MenuItem>
        ) : null}
        {options.map((o) => (
          <MenuItem
            key={o.value}
            on={o.value === value}
            onClick={() =>
              onChange(o.value, o.value === value ? desc : undefined)
            }
          >
            {o.label}
          </MenuItem>
        ))}
        {current && listOrder ? (
          <>
            <DropdownMenuSeparator />
            <MenuItem on={!desc} onClick={() => onChange(current.value, false)}>
              {t('common.list.ascending')}
            </MenuItem>
            <MenuItem on={desc} onClick={() => onChange(current.value, true)}>
              {t('common.list.descending')}
            </MenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function GroupMenu({
  options,
  value,
  onChange,
}: {
  options: readonly ArrangeOption[]
  value: string | undefined
  onChange: (value: string | undefined) => void
}) {
  if (options.length === 0) return null
  const current = options.find((o) => o.value === value)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button {...PHONE_ICON_TRIGGER} />}>
        <ArrangeLabel
          icon="layers"
          label={t('common.list.group')}
          chosen={current && t('common.list.groupBy', { by: current.label })}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-[360px] w-[200px] overflow-auto">
        <MenuItem on={!current} onClick={() => onChange(undefined)}>
          {t('common.list.noGroups')}
        </MenuItem>
        {options.map((o) => (
          <MenuItem
            key={o.value}
            on={o.value === value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </MenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ArrangeMenus<T extends RowData>({
  arrange,
}: {
  arrange: ListArrange<T>
}) {
  return (
    <>
      <SortMenu {...arrange.sort} listOrder />
      <GroupMenu {...arrange.group} />
    </>
  )
}
