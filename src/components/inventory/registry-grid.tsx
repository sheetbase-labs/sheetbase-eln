import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Icon } from '#/components/icons'
import { useFittedColumns } from './registry-fit'
import { ListViewMenu } from './list-view-menu'
import { PhoneRows } from './phone-rows'
import { usePhone } from '#/lib/use-phone'
import { Button } from '#/components/ui/button'
import { useLocalListView } from '#/lib/list-views'
import type { ListView } from '#/lib/list-views'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { isFunction, useTable } from '@tanstack/react-table'
import type {
  Column,
  OnChangeFn,
  ColumnVisibilityState,
  RowData,
  RowSelectionState,
  SortingState,
  TableState,
  Table,
} from '@tanstack/react-table'

import {
  DataGrid,
  dataGridFeatures,
} from '#/components/reui/data-grid/data-grid'
import type {
  DataGridFeatures,
  DataGridTableInstance,
} from '#/components/reui/data-grid/data-grid'
import { DataGridScrollArea } from '#/components/reui/data-grid/data-grid-scroll-area'
import { DataGridTableVirtual } from '#/components/reui/data-grid/data-grid-table-virtual'
import { Checkbox } from '#/components/ui/checkbox'
import { GROW_MIN_PX } from '#/lib/data-grid'
import { cn } from '#/lib/utils'
import { t } from '#/copy'
import type { BulkSelection } from './bulk-selection'
import {
  compareCells,
  isBand,
  sizedFromContent,
  uniformColumnIds,
} from './registry-grid-data'
import type { BandRow, RegistryColumn, RegistryRow } from './registry-grid-data'
import {
  useLinkedRegistrySelection,
  useRegistryEvents,
  useRegistryRowKeys,
  useRegistryTickKeys,
} from './registry-grid-effects'

export {
  bandRow,
  rightAligned,
  useRowFocus,
  compareCells,
  gridHeight,
} from './registry-grid-data'

export type { BandRow, RegistryColumn, RegistryRow } from './registry-grid-data'

const RegistryRenderContext = createContext<{
  name: string
  view?: ListView
  fitDropped?: ReadonlySet<string>
  labelForId: (id: string) => string
  collapsed: ReadonlySet<string>
  toggleBand: (id: string) => void
}>({
  name: '',
  labelForId: (id) => id,
  collapsed: new Set(),
  toggleBand: () => {},
})

function RegistryMenu<T extends RowData>({
  table,
}: {
  table: Table<DataGridFeatures, T>
}) {
  const { name, view, fitDropped } = useContext(RegistryRenderContext)

  return (
    <ListViewMenu
      table={table}
      name={name}
      view={view}
      fitDropped={fitDropped}
    />
  )
}

function RegistryTick({ bulk, rowId }: { bulk: BulkSelection; rowId: string }) {
  const { labelForId } = useContext(RegistryRenderContext)

  return (
    <Checkbox
      aria-label={t('library.bulk.selectRow', { id: labelForId(rowId) })}
      data-row-tick
      checked={bulk.has(rowId)}
      onCheckedChange={() => bulk.toggle(rowId)}
      onClick={(event) => event.stopPropagation()}
    />
  )
}

function SortHeader<T extends RowData>({
  column,
  right,
  children,
}: {
  column: Column<DataGridFeatures, T>
  right: boolean
  children: ReactNode
}) {
  const dir = column.getIsSorted()

  return (
    <button
      type="button"
      className={cn(
        'group/sort -mx-1 inline-flex cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent px-1 py-0.5 font-[inherit] text-inherit hover:text-fg',
        right && 'flex-row-reverse',
      )}
      onClick={() => {
        if (!dir) column.toggleSorting(false)
        else if (dir === 'asc') column.toggleSorting(true)
        else column.clearSorting()
      }}
    >
      {children}
      <Icon
        name="arrowUp"
        size={12}
        className={cn(
          'shrink-0 transition-opacity',
          dir === 'desc' && 'rotate-180',
          dir ? 'opacity-100' : 'opacity-0 group-hover/sort:opacity-40',
        )}
      />
    </button>
  )
}

export interface RegistryGridProps<T extends RowData> {
  label: string
  rows: RegistryRow<T>[]
  columns: RegistryColumn<T>[]
  getRowId: (row: T) => string

  rowSelection?: RowSelectionState
  onRowSelectionChange?: OnChangeFn<RowSelectionState>

  onRowClick?: (row: T) => void

  selectable?: boolean

  bulk?: BulkSelection

  rowLabel?: (row: T) => string

  sorting?: SortingState
  onSortingChange?: OnChangeFn<SortingState>

  view?: ListView

  sortable?: boolean

  exportName?: string
  isLoading?: boolean

  stableWidths?: boolean

  fit?: boolean

  /** Columns that go last when the list is narrow, the most needed first. */
  keepColumns?: readonly string[]

  empty?: ReactNode

  /**
   * On a phone, rows built from the columns take the table's place. A list
   * whose rows open a record sets this and shows two facts per row. Left out,
   * or `all`, each row shows every column. `false` keeps the table: for a grid of data,
   * or a page with a phone list of its own.
   */
  phoneRows?: boolean | 'all'

  /** The column the rows are grouped by: the group header says it already. */
  groupedBy?: string

  rowHeight?: number

  rowClassName?: string

  className?: string
}

function growColumnId<T extends RowData>(
  columns: readonly RegistryColumn<T>[],
  stableWidths: boolean | undefined,
): string | undefined {
  if (!stableWidths) return undefined

  return (columns.find((column) => column.meta?.grow) ?? columns.at(1))?.id
}

function useGridView(
  remembered: ListView | undefined,
  allowed: boolean,
): ListView | undefined {
  const visit = useLocalListView()

  return remembered ?? (allowed ? visit : undefined)
}

function sortingFor<T extends RowData>(
  column: RegistryColumn<T>,
  sortable: boolean,
): Partial<RegistryColumn<T>> {
  const hasValue = 'accessorFn' in column || 'accessorKey' in column
  const canSort = sortable && hasValue && column.enableSorting !== false
  const label = isFunction(column.header) ? undefined : column.header

  const meta = label
    ? { ...column.meta, headerTitle: column.meta?.headerTitle ?? label }
    : column.meta

  if (!canSort) {
    const result: Partial<RegistryColumn<T>> = { enableSorting: false }

    if (label) result.meta = meta

    return result
  }

  const right = Boolean(column.meta?.headerClassName?.includes('text-right'))
  const header = column.header

  return {
    sortFn:
      column.sortFn ??
      ((rowA, rowB, columnId) =>
        compareCells(rowA.getValue(columnId), rowB.getValue(columnId))),
    sortUndefined: 'last',
    meta,
    header: (context) => (
      <SortHeader column={context.column} right={right}>
        {isFunction(header) ? header(context) : header}
      </SortHeader>
    ),
  }
}

type Renderer = (context: never) => ReactNode

interface Renderers {
  latest: Map<string, { cell?: unknown; header?: unknown }>
  stable: Map<string, { cell?: Renderer; header?: Renderer }>
}

/**
 * Callers often rebuild their column list on every render. TanStack renders a
 * column's `cell` and `header` functions as components, so a new function
 * remounts every cell: an open row menu closes, an inline edit loses focus.
 * Each column therefore gets one function per id that lives as long as the
 * grid and calls the latest definition, so cells stay current without
 * remounting.
 */
function useStableRenderers<T extends RowData>(
  columns: RegistryColumn<T>[],
): RegistryColumn<T>[] {
  const [renderers] = useState<Renderers>(() => ({
    latest: new Map(),
    stable: new Map(),
  }))

  return useMemo(
    () =>
      columns.map((column) => {
        const id = column.id ?? ''
        renderers.latest.set(id, { cell: column.cell, header: column.header })
        const known = renderers.stable.get(id) ?? {}
        renderers.stable.set(id, known)

        const through = (kind: 'cell' | 'header'): Renderer => {
          known[kind] ??= (context) => {
            const current = renderers.latest.get(id)?.[kind]

            // SAFETY: The stored value is the column's own renderer, called with the context TanStack gave this stable wrapper.
            return isFunction(current) ? (current as Renderer)(context) : null
          }

          return known[kind]
        }

        const result = { ...column }

        if (isFunction(column.cell))
          // SAFETY: The wrapper forwards whatever context TanStack passes to the column's own renderer, so it accepts exactly what that renderer does.
          result.cell = through('cell') as typeof column.cell

        if (isFunction(column.header))
          // SAFETY: As above, for the header renderer.
          result.header = through('header') as typeof column.header

        return result
      }),
    [columns, renderers],
  )
}

/**
 * The columns a list leaves out on its own: those that say nothing here, and
 * (further down, in the fit hook) those that do not fit. A person can bring
 * either kind back, one by name or all of the empty ones together.
 */
function useHiddenColumns<T extends RowData>(
  columns: readonly RegistryColumn<T>[],
  rows: readonly RegistryRow<T>[],
  hidden: readonly string[] | undefined,
) {
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())
  const [forced, setForced] = useState<readonly string[]>([])

  const uniform = useMemo(
    () => uniformColumnIds(columns, rows),
    [columns, rows],
  )

  const autoHidden = useMemo(() => {
    const own = new Set(hidden)

    return uniform.filter((id) => !shown.has(id) && !own.has(id))
  }, [uniform, shown, hidden])

  const columnVisibility = useMemo<ColumnVisibilityState>(
    () =>
      Object.fromEntries(
        [...(hidden ?? []), ...autoHidden].map((id) => [id, false]),
      ),
    [hidden, autoHidden],
  )

  const showEmpty = (id?: string) =>
    setShown(new Set([...shown, ...(id ? [id] : autoHidden)]))

  const showFit = (id: string) => setForced([...forced, id])

  return { autoHidden, columnVisibility, forced, showEmpty, showFit }
}

function columnLabel<T extends RowData>(
  columns: readonly RegistryColumn<T>[],
  id: string,
) {
  const column = columns.find((c) => c.id === id)
  const header = column?.header

  return column?.meta?.headerTitle ?? (isFunction(header) ? id : (header ?? id))
}

/**
 * What a phone row leaves out: the same as the table. That is the columns the
 * person hid, the one the list is grouped by (its band names it) and the ones
 * that say the same on every row.
 */
function phoneHiddenIds(
  hidden: readonly string[] = [],
  view: ListView | undefined,
  groupedBy: string | undefined,
  autoHidden: readonly string[],
): ReadonlySet<string> {
  return new Set([
    ...hidden,
    ...(view?.hidden ?? []),
    ...(groupedBy ? [groupedBy] : []),
    ...autoHidden,
  ])
}

/** A group's name and count; a counted group folds away when it is pressed. */
function BandLabel({ band, className }: { band: BandRow; className: string }) {
  const { collapsed, toggleBand } = useContext(RegistryRenderContext)
  const foldable = band.__count !== undefined
  const folded = collapsed.has(band.id)

  const body = (
    <>
      {foldable ? (
        <Icon
          name="chevronRight"
          size={12}
          className={cn('transition-transform', !folded && 'rotate-90')}
        />
      ) : null}
      {band.__lead}
      {band.__band}
      {band.__count !== undefined ? (
        <span className="num -ml-0.5 font-normal">{band.__count}</span>
      ) : null}
    </>
  )

  const look =
    'relative flex w-max items-center gap-1.5 whitespace-nowrap font-sans text-label font-medium text-fg-muted'

  if (!foldable)
    return (
      <span data-band="" className={cn(className, look)}>
        {body}
      </span>
    )

  return (
    <button
      type="button"
      data-band=""
      aria-expanded={!folded}
      className={cn(
        className,
        look,
        'cursor-pointer border-0 text-left hover:text-fg',
      )}
      onClick={(event) => {
        event.stopPropagation()
        toggleBand(band.id)
      }}
    >
      {body}
    </button>
  )
}

/**
 * A column's cell, except on a band row, where the first column paints the
 * band's label and the last its action, and the rest only the band's colour.
 */
function bandAwareCell<T extends RowData>(
  column: RegistryColumn<RegistryRow<T>>,
  id: string,
): RegistryColumn<RegistryRow<T>>['cell'] {
  return (context) => {
    const original = context.row.original

    if (!isBand(original)) {
      const cell = column.cell

      return isFunction(cell)
        ? cell(context)
        : (context.getValue<ReactNode>() ?? null)
    }

    // Which columns show changes with the width of the screen, so the label
    // goes to the first one in view, whichever that is.
    const shown = context.table
      .getVisibleLeafColumns()
      .map((visible) => visible.id)

    const index = shown.indexOf(id)
    const count = shown.length
    const labelIndex = shown[0] === '__bulk' ? 1 : 0

    const left = index === 0 ? '-ml-6 pl-6' : '-ml-2.5'

    const right = index === count - 1 ? '-mr-6' : '-mr-2.5'

    const paint = `block h-[33px] bg-surface-muted ${left} ${right}`

    const reach =
      index === 0 ? 'min-w-[calc(100%+2.125rem)]' : 'min-w-[calc(100%+1.25rem)]'

    if (index === labelIndex) {
      return <BandLabel band={original} className={`${paint} ${reach}`} />
    }

    if (index === count - 1 && original.__action) {
      return (
        <span
          className={`${paint} flex items-center justify-end pr-6 text-label`}
        >
          {original.__action}
        </span>
      )
    }

    return <span className={paint} />
  }
}

/** The record ids on screen and which of them are ticked for a bulk action. */
function useRecordTicks<T extends RowData>(
  rows: readonly RegistryRow<T>[],
  getRowId: (row: T) => string,
  bulk: RegistryGridProps<T>['bulk'],
  isLoading: boolean,
) {
  const recordIdKey = rows
    .flatMap((row) => (isBand(row) ? [] : [getRowId(row)]))
    .join('\u0000')

  const recordIds = useMemo(
    () => (recordIdKey ? recordIdKey.split('\u0000') : []),
    [recordIdKey],
  )

  const recordIdsRef = useRef(recordIds)
  useLayoutEffect(() => {
    recordIdsRef.current = recordIds
  }, [recordIds])

  const retain = bulk?.retain
  const retainRef = useRef(retain)

  useLayoutEffect(() => {
    retainRef.current = retain
  })

  useEffect(() => {
    if (!isLoading) retainRef.current?.(recordIds)
  }, [recordIds, isLoading])
  const bulkIds = new Set(bulk?.ids)
  const ticked = recordIds.filter((id) => bulkIds.has(id))
  const allTicked = recordIds.length > 0 && ticked.length === recordIds.length

  const showTicks = Boolean(bulk) && ticked.length > 0

  return { recordIds, recordIdsRef, ticked, allTicked, showTicks }
}

/** The leading column of tick boxes, shown once a row has been ticked. */
const TICK_PX = 48

function tickColumn<T extends RowData>(
  bulk: NonNullable<RegistryGridProps<T>['bulk']>,
  allTicked: boolean,
  ticked: number,
  recordIdsRef: RefObject<string[]>,
): RegistryColumn<RegistryRow<T>> {
  return {
    id: '__bulk',
    enableSorting: false,
    enableResizing: false,

    size: TICK_PX,
    minSize: TICK_PX,
    maxSize: TICK_PX,
    // The box is all there is, so a tight cell must not add an ellipsis.
    meta: {
      headerClassName: 'w-9 pr-0! text-clip!',
      cellClassName: 'w-9 pr-0! text-clip!',
    },
    header: () => (
      <Checkbox
        aria-label={t('library.bulk.selectAll')}
        checked={allTicked}
        indeterminate={ticked > 0 && !allTicked}
        onCheckedChange={(on) => bulk.setMany(recordIdsRef.current, on)}
        onClick={(event) => event.stopPropagation()}
      />
    ),
    cell: ({ row }) => <RegistryTick bulk={bulk} rowId={row.id} />,
  }
}

/** Sorting, the grow column and band rows, applied to every column. */
function decorateColumns<T extends RowData>(
  columns: RegistryColumn<RegistryRow<T>>[],
  o: {
    labelIndex: number
    sortable: boolean
    growId?: string
    shrinkId?: string
    stableWidths: boolean
  },
): RegistryColumn<RegistryRow<T>>[] {
  return columns.map((column): RegistryColumn<RegistryRow<T>> => {
    const result = { ...column }
    Object.assign(result, sortingFor(column, o.sortable))

    if (o.growId !== undefined && column.id === o.growId) {
      result.meta = { ...result.meta, grow: true }

      // The tick column takes its width from the name, so ticking a row never
      // makes another column disappear.
      if (o.labelIndex > 0)
        result.size =
          Math.min(result.size ?? GROW_MIN_PX, GROW_MIN_PX) - TICK_PX
    }

    // In a table that sizes itself, the name column gives up spare width
    // before anything is hidden: it takes what the others leave and cuts
    // its text, instead of its longest title forcing columns out.
    if (!o.stableWidths && column.id !== undefined && column.id === o.shrinkId)
      result.meta = {
        ...result.meta,
        headerClassName: cn(
          result.meta?.headerClassName,
          'w-full min-w-56 max-md:min-w-32',
        ),
        cellClassName: cn(
          result.meta?.cellClassName,
          'w-full min-w-56 max-md:min-w-32 max-w-0 overflow-hidden text-ellipsis',
        ),
      }
    result.cell = bandAwareCell(column, column.id ?? '')

    return result
  })
}

/** Groups the person has folded away: their rows leave the table. */
function useFoldedGroups<T extends RowData>(rows: readonly RegistryRow<T>[]) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())

  const toggleBand = useCallback(
    (id: string) =>
      setCollapsed((now) => {
        const next = new Set(now)

        if (!next.delete(id)) next.add(id)

        return next
      }),
    [],
  )

  const shownRows = useMemo(() => {
    if (collapsed.size === 0) return rows

    let folded = false

    return rows.filter((row) => {
      if (isBand(row)) {
        folded = collapsed.has(row.id)

        return true
      }

      return !folded
    })
  }, [rows, collapsed])

  return { collapsed, toggleBand, shownRows }
}

/** Where sorting and hidden columns come from: the page, or the saved view. */
function useGridSort<T extends RowData>(
  rows: readonly RegistryRow<T>[],
  given: {
    view: RegistryGridProps<T>['view']
    sorting?: SortingState
    onSortingChange?: OnChangeFn<SortingState>
  },
  sortableProp: boolean,
) {
  const view = useGridView(
    given.view,
    given.sorting === undefined && sortableProp,
  )

  const sorting = given.sorting ?? view?.sorting

  const onSortingChange: OnChangeFn<SortingState> | undefined =
    given.onSortingChange ?? view?.setSorting

  const grouped = rows.some((row) => isBand(row))
  const sortable = sortableProp && sorting !== undefined && !grouped

  return { view, sorting, onSortingChange, sortable, hidden: view?.hidden }
}

export function RegistryGrid<T extends RowData>({
  label,
  rows,
  columns,
  getRowId,
  rowSelection = {},
  onRowSelectionChange,
  onRowClick,
  selectable = true,
  className,
  sorting: sortingProp,
  onSortingChange: onSortingChangeProp,
  view: viewProp,
  sortable: sortableProp = true,
  exportName,
  rowHeight = 33,
  bulk,
  rowLabel,
  isLoading = false,
  stableWidths = false,
  fit,
  keepColumns,
  empty,
  phoneRows = fit === false ? false : undefined,
  groupedBy,
}: RegistryGridProps<T>) {
  const phone = usePhone()

  const { view, sorting, onSortingChange, sortable, hidden } = useGridSort(
    rows,
    {
      view: viewProp,
      sorting: sortingProp,
      onSortingChange: onSortingChangeProp,
    },
    sortableProp,
  )

  const { autoHidden, columnVisibility, forced, showEmpty, showFit } =
    useHiddenColumns(
      columns,
      rows,
      groupedBy ? [...(hidden ?? []), groupedBy] : hidden,
    )

  const events = useRegistryEvents({
    getRowId,
    onRowClick,
    onRowSelectionChange,
    onSortingChange,
    view,
  })

  useLinkedRegistrySelection({
    rows,
    getRowId,
    selectable,
    rowSelection,
    onRowSelectionChange,
  })
  const gridRef = useRegistryRowKeys(selectable, rows)

  const { collapsed, toggleBand, shownRows } = useFoldedGroups(rows)

  // Only rows on screen can be ticked: "select all" then Archive must never
  // reach a record inside a folded group.
  const { recordIdsRef, ticked, allTicked, showTicks } = useRecordTicks(
    shownRows,
    getRowId,
    bulk,
    isLoading,
  )

  useRegistryTickKeys(gridRef, bulk?.toggle, rows, getRowId)

  const hasView = Boolean(view)

  const rowById = useMemo(
    () =>
      new Map(
        rows.flatMap((row): [string, T][] =>
          isBand(row) ? [] : [[getRowId(row), row]],
        ),
      ),
    [rows, getRowId],
  )

  const allColumns = useMemo<RegistryColumn<RegistryRow<T>>[]>(() => {
    const sized = sizedFromContent(columns, rows)
    // SAFETY: The decorated cell below intercepts every band before invoking a record column's renderer.
    const body = sized as RegistryColumn<RegistryRow<T>>[]

    const tools: RegistryColumn<RegistryRow<T>>[] = []

    if (!bulk || !showTicks) return [...body, ...tools]

    const tick = tickColumn<T>(bulk, allTicked, ticked.length, recordIdsRef)

    return [tick, ...body, ...tools]
  }, [columns, rows, bulk, showTicks, allTicked, ticked.length, recordIdsRef])

  const labelIndex = showTicks ? 1 : 0

  const growId = growColumnId(columns, stableWidths)
  const shrinkId = growColumnId(columns, true)

  const fresh = useMemo(
    () =>
      decorateColumns(allColumns, {
        labelIndex,
        sortable,
        growId,
        shrinkId,
        stableWidths,
      }),
    [allColumns, labelIndex, sortable, growId, shrinkId, stableWidths],
  )

  const decorated = useStableRenderers(fresh)

  const { columnPinning, dropped, visibility } = useFittedColumns({
    gridRef,
    ids: allColumns.map((column) => column.id),
    ticks: showTicks,
    hidden: columnVisibility,
    keep: keepColumns,
    force: forced,
    fit,
    rowCount: rows.length,
    viewing: Boolean(view),
  })

  const state: Partial<TableState<DataGridFeatures>> = {
    rowSelection,
    columnPinning,
  }

  if (sortable) state.sorting = sorting

  if (visibility) state.columnVisibility = visibility

  const table = useTable({
    features: dataGridFeatures,
    columns: decorated,
    data: shownRows,
    state,
    onRowSelectionChange: onRowSelectionChange
      ? events.onRowSelectionChange
      : undefined,
    onSortingChange:
      sortable && onSortingChange ? events.onSortingChange : undefined,
    onColumnVisibilityChange: view
      ? events.onColumnVisibilityChange
      : undefined,

    getRowId: (row) => (isBand(row) ? row.id : getRowId(row)),

    manualPagination: true,

    enableRowSelection: (row) => !isBand(row.original),
  })

  const renderContext = useMemo(
    () => ({
      name: exportName ?? label,
      view,
      fitDropped: dropped,
      collapsed,
      toggleBand,
      labelForId: (id: string) => {
        const row = rowById.get(id)

        return rowLabel && row ? rowLabel(row) : id
      },
    }),
    [
      exportName,
      label,
      view,
      dropped,
      rowById,
      rowLabel,
      collapsed,
      toggleBand,
    ],
  )

  const labelOf = (id: string) => columnLabel(columns, id)

  const showPhoneRows =
    phoneRows !== false && phone && !isLoading && rows.length > 0

  const hiddenIds = phoneHiddenIds(hidden, viewProp, groupedBy, autoHidden)

  return (
    <RegistryRenderContext value={renderContext}>
      {showPhoneRows ? (
        <PhoneRows
          table={table}
          label={label}
          onRowClick={events.onRowClick}
          hiddenIds={hiddenIds}
          all={phoneRows !== true}
        />
      ) : null}
      <RegistryTable
        hidden={showPhoneRows}
        footer={
          phone ? null : (
            <HiddenColumns
              empty={namedColumns(autoHidden, labelOf)}
              fit={namedColumns([...dropped], labelOf)}
              onShowEmpty={showEmpty}
              onShowFit={showFit}
            />
          )
        }
        table={table}
        gridRef={gridRef}
        rowHeight={rowHeight}
        className={className}
        recordCount={rows.length}
        isLoading={isLoading}
        stableWidths={stableWidths}
        empty={empty}
        label={label}
        onRowClick={events.onRowClick}
        menu={hasView}
      />
    </RegistryRenderContext>
  )
}

function RegistryTable<T extends RowData>({
  table,
  gridRef,
  rowHeight,
  className,
  recordCount,
  isLoading,
  stableWidths,
  empty,
  label,
  onRowClick,
  menu,
  hidden = false,
  footer,
}: {
  hidden?: boolean
  footer?: ReactNode
  table: DataGridTableInstance<T>
  gridRef: RefObject<HTMLDivElement | null>
  rowHeight: number
  className?: string
  recordCount: number
  isLoading: boolean
  stableWidths: boolean
  empty?: ReactNode
  label: string
  onRowClick?: (row: T) => void

  menu: boolean
}) {
  const style: CSSProperties & {
    '--grid-row-h'?: string
    '--data-grid-surface'?: string
  } = { '--data-grid-surface': 'var(--surface)' }

  if (rowHeight !== 33) style['--grid-row-h'] = `${rowHeight}px`

  const entering = useArrival(isLoading)

  const sharesWidth =
    stableWidths &&
    table.getAllLeafColumns().some((column) => column.columnDef.meta?.grow)

  return (
    <div
      ref={gridRef}
      style={style}
      data-arriving={entering ? '' : undefined}
      className={cn(
        hidden ? 'hidden' : 'flex',
        'group/registry relative h-full min-h-0 flex-col [&_[data-pinned]]:shadow-none! [&>*]:min-h-0 [&>*]:flex-1',
        // Only a list with a name column shares spare width by its own size. A
        // size container never grows with what it holds, which a wide grid needs.
        sharesWidth && '[container-type:inline-size]',
        className,
      )}
    >
      {menu && !hidden ? (
        <div className="absolute top-0 right-1 z-20 flex h-[31px] items-center bg-surface-muted pl-1 opacity-0 transition-opacity group-hover/registry:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100">
          <RegistryMenu table={table} />
        </div>
      ) : null}
      {/* The phone rows draw the same cells, so none are drawn twice. */}
      {hidden ? null : (
        <DataGrid
          className="min-h-0 flex-1"
          table={table}
          recordCount={recordCount}
          isLoading={isLoading}
          emptyMessage={empty}
          i18n={{ labels: { tableLabel: label } }}
          onRowClick={onRowClick}

          tableLayout={{
            width: stableWidths ? 'fixed' : 'auto',
            headerSticky: false,
            columnsPinnable: true,
          }}
          tableClassNames={{
            base: 'num-cols registry-table w-full whitespace-nowrap',

            headerRow: 'bg-surface-muted',

            header: `[&_th]:h-[31px] [&_th]:px-2.5 [&_th:first-child]:pl-6 max-md:[&_th:first-child]:pl-3 [&_th:last-child]:pr-6 max-md:[&_th:last-child]:pr-3 [&_th]:text-label [&_th]:text-fg-muted [&_th]:border-border${
              menu
                ? ' [&_th:last-child]:pr-11 max-md:[&_th:last-child]:pr-9'
                : ''
            }`,
            body:
              '[&_td:has([data-band])]:z-40! [&_td:has([data-band])]:contain-none! [&_td:has([data-band])]:overflow-visible [&_td_a.mono]:text-fg [&_td_a[data-record-link]]:text-fg [&_td]:border-border-subtle [&_tr:hover_td]:bg-row-hover [&_tr:active:not(:has([data-band]))_td]:bg-nav-selected [&_td]:h-[var(--grid-row-h,33px)] [&_td]:py-0 [&_td]:px-2.5 [&_td:first-child]:pl-6 max-md:[&_td:first-child]:pl-3 [&_td:last-child]:pr-6 max-md:[&_td:last-child]:pr-3' +
              (stableWidths
                ? ' [&_td]:overflow-hidden [&_td]:text-ellipsis'
                : ''),
          }}
        >
          <DataGridScrollArea orientation="both" className="h-full">
            <DataGridTableVirtual
              height="100%"
              estimateSize={rowHeight}
              overscan={12}
            />
          </DataGridScrollArea>
        </DataGrid>
      )}
      {footer}
    </div>
  )
}

/**
 * Columns a list left out because they say nothing in this view (empty, or
 * the same on every row). Said once, under the table, with a way back.
 */
type HiddenColumn = { id: string; label: string }

/** A column with no header, such as row actions, has no name to offer. */
function namedColumns(
  ids: string[],
  labelOf: (id: string) => string,
): HiddenColumn[] {
  return ids.flatMap((id) => {
    const label = labelOf(id)

    return label.trim() === '' ? [] : [{ id, label }]
  })
}

function HiddenColumns({
  empty,
  fit,
  onShowEmpty,
  onShowFit,
}: {
  empty: HiddenColumn[]
  fit: HiddenColumn[]
  onShowEmpty: (id?: string) => void
  onShowFit: (id: string) => void
}) {
  if (empty.length === 0 && fit.length === 0) return null

  return (
    <div
      data-hidden-columns
      className="flex h-7 flex-none! shrink-0 items-center gap-3 overflow-hidden border-t border-border-subtle px-6 text-label text-fg-muted"
    >
      {fit.length > 0 ? (
        <HiddenGroup
          lead={t('library.listView.hiddenToFit')}
          columns={fit}
          onShow={onShowFit}
        />
      ) : null}
      {empty.length > 0 ? (
        <>
          <HiddenGroup
            lead={t('library.listView.hiddenEmpty')}
            columns={empty}
            onShow={onShowEmpty}
          />
          <Button size="sm" variant="quiet" onClick={() => onShowEmpty()}>
            {t('library.listView.showHidden')}
          </Button>
        </>
      ) : null}
    </div>
  )
}

/** The names are buttons: one click brings that column back. */
function HiddenGroup({
  lead,
  columns,
  onShow,
}: {
  lead: string
  columns: HiddenColumn[]
  onShow: (id: string) => void
}) {
  return (
    <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
      <span>{lead}:</span>
      {columns.map((column) => (
        <button
          key={column.id}
          type="button"
          className="cursor-pointer rounded-sm border-0 bg-transparent px-1 text-label text-fg underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
          onClick={() => onShow(column.id)}
        >
          {column.label}
        </button>
      ))}
    </span>
  )
}

function useArrival(isLoading: boolean): boolean {
  const [arriving, setArriving] = useState(false)
  const wasLoading = useRef(isLoading)

  useEffect(() => {
    const arrived = wasLoading.current && !isLoading

    wasLoading.current = isLoading

    if (!arrived) return

    setArriving(true)

    const done = window.setTimeout(() => setArriving(false), 260)

    return () => window.clearTimeout(done)
  }, [isLoading])

  return arriving
}
