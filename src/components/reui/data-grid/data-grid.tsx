'use client'

'use no memo'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import type { ReactNode } from 'react'
import { mergeDataGridI18n } from '#/components/reui/data-grid/data-grid-i18n'
import type {
  DataGridI18nConfig,
  DataGridI18nOverrides,
} from '#/components/reui/data-grid/data-grid-i18n'
import type { DataGridTableInstance } from '#/components/reui/data-grid/data-grid-features'
import type {
  ColumnFiltersState,
  SortingState,
  Table,
  TableFeatures,
} from '@tanstack/react-table'

import { cn } from '#/lib/utils'

export { dataGridFeatures } from '#/components/reui/data-grid/data-grid-features'

export type {
  DataGridColumnCellEdit,
  DataGridColumnMeta,
  DataGridFeatures,
  DataGridTableInstance,
} from '#/components/reui/data-grid/data-grid-features'

export {
  getColumnHeaderLabel,
  getDataGridHeaderSpans,
  toDataGridDomId,
} from '#/components/reui/data-grid/data-grid-columns'

export {
  dataGridCellSelectionCellClasses,
  getDataGridCellSelectionCellAttrs,
} from '#/components/reui/data-grid/data-grid-selection'

export type { DataGridCellSelectionCellAttrs } from '#/components/reui/data-grid/data-grid-selection'

export type DataGridApiFetchParams = {
  pageIndex: number
  pageSize: number
  sorting?: SortingState
  filters?: ColumnFiltersState
  searchQuery?: string
}

export type DataGridApiResponse<T> = {
  data: T[]
  empty: boolean
  pagination: {
    total: number
    page: number
  }
}

export type DataGridLayoutProps<TData extends object> = Omit<
  DataGridProps<TableFeatures, TData>,
  'table' | 'children'
>

export interface DataGridContextProps<TData extends object> {
  props: DataGridLayoutProps<TData>
  table: DataGridTableInstance<TData>
  recordCount: number
  isLoading: boolean

  gridId: string

  i18n: DataGridI18nConfig

  autoSize?: DataGridAutoSizeController
}

export type DataGridAutoSizeController = {
  apply: (freeSpace: number) => boolean

  preview: (
    freeSpace: number,
  ) => { columnId: string; current: number; size: number } | null

  adopt: (columnId: string, size: number) => void
}

type DataGridAutoSizeReflowState = {
  applied: { columnId: string; base: number; grown: number } | null
  settleTimer: ReturnType<typeof setTimeout> | null
  pendingFreeSpace: number
  lastCommitAt: number
}

type DataGridPartialState<TData extends object> = Partial<
  DataGridTableInstance<TData>['state']
>

type DataGridPartialAtoms<TData extends object> = Partial<
  DataGridTableInstance<TData>['atoms']
>

function readDataGridState<TData extends object>(
  table: DataGridTableInstance<TData>,
): DataGridPartialState<TData> {
  return table.state
}

function readDataGridAtoms<TData extends object>(
  table: DataGridTableInstance<TData>,
): DataGridPartialAtoms<TData> {
  return table.atoms
}

type DataGridTableStore = DataGridTableInstance<object>['store']

const dataGridAutoSizeStates = new WeakMap<
  DataGridTableStore,
  DataGridAutoSizeReflowState
>()

function getDataGridAutoSizeState(
  store: DataGridTableStore,
): DataGridAutoSizeReflowState {
  let state = dataGridAutoSizeStates.get(store)

  if (!state) {
    state = {
      applied: null,
      settleTimer: null,
      pendingFreeSpace: 0,
      lastCommitAt: 0,
    }
    dataGridAutoSizeStates.set(store, state)
  }

  return state
}

function createDataGridAutoSizeController<TData extends object>(
  getTable: () => DataGridTableInstance<TData>,
): DataGridAutoSizeController {
  const SETTLE_MS = 150

  const resolveReflow = (freeSpace: number) => {
    const table = getTable()
    const state = getDataGridAutoSizeState(table.store)

    const columnSizing: Record<string, number | undefined> =
      readDataGridAtoms(table).columnSizing?.get() ?? table.state.columnSizing

    if (!state.applied) return null

    const autoSizeColumn = table
      .getVisibleLeafColumns()
      .find(
        (column) => column.columnDef.meta?.autoSize && column.getCanResize(),
      )

    if (!autoSizeColumn || autoSizeColumn.id !== state.applied.columnId)
      return null

    const currentSize = columnSizing[state.applied.columnId]

    if (currentSize !== undefined && currentSize !== state.applied.grown) {
      return null
    }

    const freeAtBase = freeSpace + (state.applied.grown - state.applied.base)
    const resolvedMinSize = autoSizeColumn.columnDef.minSize

    const hasConsumerMinSize =
      table.options.defaultColumn?.minSize !== undefined ||
      resolvedMinSize !== table.getDefaultColumnDef().minSize

    const floor =
      hasConsumerMinSize && resolvedMinSize !== undefined
        ? resolvedMinSize
        : state.applied.base

    const target = Math.max(floor, state.applied.base + freeAtBase)

    return {
      table,
      state,
      applied: state.applied,
      target,

      maxSize: autoSizeColumn.columnDef.maxSize!,
    }
  }

  const reflow = (freeSpace: number): boolean => {
    const resolved = resolveReflow(freeSpace)

    if (!resolved) return false
    const { table, state, applied, target } = resolved

    if (Math.abs(target - applied.grown) < 1) return false
    state.applied = { ...applied, grown: target }
    table.setColumnSizing((old) => ({
      ...old,
      [applied.columnId]: target,
    }))

    return true
  }

  return {
    preview(freeSpace: number) {
      const resolved = resolveReflow(freeSpace)

      return resolved
        ? {
            columnId: resolved.applied.columnId,
            current: Math.min(resolved.applied.grown, resolved.maxSize),
            size: Math.min(resolved.target, resolved.maxSize),
          }
        : null
    },
    adopt(columnId: string, size: number) {
      const state = getDataGridAutoSizeState(getTable().store)

      if (state.applied?.columnId === columnId) {
        state.applied = { ...state.applied, grown: size }
      }
    },
    apply(freeSpace: number) {
      const table = getTable()
      const state = getDataGridAutoSizeState(table.store)

      const columnSizing: Record<string, number | undefined> =
        readDataGridAtoms(table).columnSizing?.get() ?? table.state.columnSizing

      if (state.applied && columnSizing[state.applied.columnId] === undefined) {
        state.applied = null
      }

      const autoSizeColumn = table
        .getVisibleLeafColumns()
        .find(
          (column) => column.columnDef.meta?.autoSize && column.getCanResize(),
        )

      if (autoSizeColumn && state.applied?.columnId === autoSizeColumn.id) {
        state.pendingFreeSpace = freeSpace
        const now = Date.now()

        if (now - state.lastCommitAt > SETTLE_MS) {
          state.lastCommitAt = now

          return reflow(freeSpace)
        }

        if (state.settleTimer !== null) clearTimeout(state.settleTimer)
        state.settleTimer = setTimeout(() => {
          state.settleTimer = null
          state.lastCommitAt = Date.now()
          reflow(state.pendingFreeSpace)
        }, SETTLE_MS)

        return false
      }

      const fillWidth = Math.max(0, freeSpace)

      if (fillWidth <= 0) return false

      if (!autoSizeColumn) {
        return false
      }

      const currentSize = columnSizing[autoSizeColumn.id]

      if (currentSize !== undefined && currentSize !== state.applied?.grown) {
        return false
      }

      const revert =
        state.applied &&
        columnSizing[state.applied.columnId] === state.applied.grown
          ? state.applied
          : null

      const base = columnSizing[autoSizeColumn.id] ?? autoSizeColumn.getSize()
      const grown = base + fillWidth

      state.applied = { columnId: autoSizeColumn.id, base, grown }
      table.setColumnSizing((old) => {
        const next = { ...old, [autoSizeColumn.id]: grown }

        if (revert && next[revert.columnId] === revert.grown) {
          next[revert.columnId] = revert.base
        }

        return next
      })

      return true
    },
  }
}

export type DataGridRequestParams = {
  pageIndex: number
  pageSize: number
  sorting?: SortingState
  columnFilters?: ColumnFiltersState
}

export type DataGridCellsChangeSource =
  'paste' | 'cut' | 'clear' | 'fill' | 'edit'

export interface DataGridCellChange<TData> {
  rowId: string
  columnId: string

  row: TData

  previousValue: unknown

  value: unknown
}

export interface DataGridCopyDetails {
  text: string

  grid: string[][]

  cut: boolean
}

export interface DataGridCellSelectionBound {
  minRowIndex: number
  maxRowIndex: number
  minColumnIndex: number
  maxColumnIndex: number
}

export interface DataGridCellSelectionSnapshot {
  focused: { rowId: string; columnId: string } | null

  bounds: DataGridCellSelectionBound[]

  activeBound: DataGridCellSelectionBound | null

  visibleCellCount: number
}

export interface DataGridCellRejection {
  rowId: string
  columnId: string
  raw: string
  reason: 'readonly' | 'invalid'
}

export type DataGridRowStatus = 'new' | 'dirty' | 'deleted'

export type DataGridCellStatus = 'dirty' | 'invalid'

export interface DataGridCellEditRequest<TData> {
  rowId: string
  columnId: string
  row: TData
  previousValue: unknown

  initialText?: string
}

export interface DataGridCellsChangeDetails<TData> {
  source: DataGridCellsChangeSource
  changes: DataGridCellChange<TData>[]
  rejected: DataGridCellRejection[]
}

export interface DataGridProps<
  TFeatures extends TableFeatures,
  TData extends object,
> {
  className?: string
  table?: Table<TFeatures, TData>
  recordCount: number
  children?: ReactNode
  onRowClick?: (row: TData) => void

  onCellsChange?: (details: DataGridCellsChangeDetails<TData>) => void

  onCellEditRequest?: (request: DataGridCellEditRequest<TData>) => void

  onCellSelectionChange?: (snapshot: DataGridCellSelectionSnapshot) => void

  onCellsCopy?: (details: DataGridCopyDetails) => void

  onRowCreate?: () => void

  rowCreateLabel?: ReactNode

  appendRow?: ReactNode

  getRowStatus?: (row: TData) => DataGridRowStatus | undefined

  getCellStatus?: (
    row: TData,
    columnId: string,
  ) => DataGridCellStatus | undefined
  isLoading?: boolean

  i18n?: DataGridI18nOverrides
  loadingMode?: 'skeleton' | 'spinner'
  loadingMessage?: ReactNode | string
  fetchingMoreMessage?: ReactNode | string
  allRowsLoadedMessage?: ReactNode | string
  emptyMessage?: ReactNode | string
  tableLayout?: {
    dense?: boolean
    cellBorder?: boolean
    rowBorder?: boolean
    rowRounded?: boolean
    stripped?: boolean
    headerBackground?: boolean
    footerBackground?: boolean
    headerBorder?: boolean
    headerSticky?: boolean
    width?: 'auto' | 'fixed'
    columnsVisibility?: boolean
    columnsResizable?: boolean
    columnsResizeMode?: 'onChange' | 'onEnd'
    columnsPinnable?: boolean
    columnsMovable?: boolean
    columnsDraggable?: boolean
    rowsDraggable?: boolean
    rowsPinnable?: boolean

    cellSelection?: boolean

    cellSelectionMode?: 'single' | 'range'

    cellFillHandle?: boolean

    cellEditMode?: 'dblclick' | 'click'

    cellEditEnterAdvance?: boolean

    cellFillHandleVariant?: 'dot' | 'ring' | 'square'
  }
  tableClassNames?: {
    base?: string
    header?: string
    headerRow?: string
    headerSticky?: string
    body?: string
    bodyRow?: string
    footer?: string
    edgeCell?: string

    rowNew?: string
    rowDirty?: string
    rowDeleted?: string

    rowPinned?: string

    rowCreate?: string

    cellFillHandle?: string
  }
}

const DataGridContext = createContext<DataGridContextProps<any> | undefined>(
  undefined,
)

function useDataGrid<
  TData extends object = any,
>(): DataGridContextProps<TData> {
  const context = useContext(DataGridContext)

  if (!context) {
    throw new Error('useDataGrid must be used within a DataGridProvider')
  }

  return context
}

type DataGridStateAtom<TValue> = {
  get: () => TValue
  subscribe: (listener: () => void) => { unsubscribe: () => void }
}

const noopUnsubscribe = () => {}

function useDataGridAtom<TValue>(
  atom: DataGridStateAtom<TValue> | undefined,
): TValue | undefined
function useDataGridAtom<TValue, TSelected>(
  atom: DataGridStateAtom<TValue> | undefined,
  select: (value: TValue | undefined) => TSelected,
): TSelected
function useDataGridAtom<TValue, TSelected>(
  atom: DataGridStateAtom<TValue> | undefined,
  select?: (value: TValue | undefined) => TSelected,
): TSelected | TValue | undefined {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!atom) return noopUnsubscribe
      const subscription = atom.subscribe(onChange)

      return () => subscription.unsubscribe()
    },
    [atom],
  )

  const getSnapshot = () => (select ? select(atom?.get()) : atom?.get())

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const DATA_GRID_UNPUBLISHED_STATE = new Set(['cellSelection', 'columnResizing'])

function isDataGridPropNode(value: unknown): value is object {
  if (!(value instanceof Object) || value instanceof Function) return false

  if (Array.isArray(value)) return false

  return (
    '$$typeof' in value || Object.getPrototypeOf(value) !== Object.prototype
  )
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- JSON.stringify calls a replacer with each prop's raw value, and a prop may hold anything its declared type allows (callback, React node, state slice, class instance).
function dataGridPropsSignatureReplacer(_key: string, value: unknown) {
  if (value instanceof Function) return 'fn'

  if (isDataGridPropNode(value)) return 'node'

  return value
}

function getDataGridStateInputs<TData extends object>(
  table: DataGridTableInstance<TData>,
  props: DataGridLayoutProps<TData>,
  autoSize: DataGridAutoSizeController,
): unknown[] {
  const inputs: unknown[] = [
    autoSize,
    table.options.data,
    table.options.columns,
    JSON.stringify(props, dataGridPropsSignatureReplacer),
  ]

  for (const [key, slice] of Object.entries(table.state)) {
    if (!DATA_GRID_UNPUBLISHED_STATE.has(key)) inputs.push(key, slice)
  }

  return inputs
}

function getDataGridCallbackInputs<TData extends object>(
  props: DataGridLayoutProps<TData>,
): unknown[] {
  return Object.values(props).filter(
    (value) => value instanceof Function || isDataGridPropNode(value),
  )
}

const isSameDataGridInputs = (previous: unknown[], next: unknown[]) =>
  previous.length === next.length &&
  next.every((input, index) => Object.is(input, previous[index]))

function DataGridProvider<TData extends object>({
  children,
  table,
  ...props
}: DataGridLayoutProps<TData> & {
  table: DataGridTableInstance<TData>
  children?: ReactNode
}) {
  const gridId = useId()

  const i18n = mergeDataGridI18n(props.i18n)
  const latestRef = useRef({ props, i18n, table })

  // react-doctor-disable-next-line react-doctor/no-ref-current-in-render -- stable context identity with live reads is the whole point of the getters; an effect write is a commit stale.
  latestRef.current = { props, i18n, table }

  const resizeMode =
    props.tableLayout?.columnsResizable && props.tableLayout.columnsResizeMode
      ? props.tableLayout.columnsResizeMode
      : undefined

  useEffect(() => {
    if (!resizeMode) return

    if (table.options.columnResizeMode === resizeMode) return
    table.setOptions((old) => ({ ...old, columnResizeMode: resizeMode }))
  }, [table, resizeMode])

  const cellSelectionOn = !!props.tableLayout?.cellSelection
  useEffect(() => {
    if (!cellSelectionOn || readDataGridAtoms(table).cellSelection == null) {
      return
    }

    if (table.options.autoResetCellSelection === false) return
    table.setOptions((old) => ({ ...old, autoResetCellSelection: false }))
  }, [table, cellSelectionOn])

  const pagination = readDataGridState(table).pagination
  const pageKey = `${pagination?.pageIndex}:${pagination?.pageSize}`
  const previousPageKeyRef = useRef(pageKey)
  useEffect(() => {
    if (previousPageKeyRef.current === pageKey) return
    previousPageKeyRef.current = pageKey

    if (
      !cellSelectionOn ||
      readDataGridAtoms(latestRef.current.table).cellSelection == null
    ) {
      return
    }

    latestRef.current.table.resetCellSelection(true)
  }, [pageKey, cellSelectionOn])

  const autoSize = useMemo(
    () => createDataGridAutoSizeController(() => latestRef.current.table),
    [table.store],
  )

  const committedOptionsRef = useRef(table.options)
  const hasMemoizedOptions = committedOptionsRef.current === table.options
  useLayoutEffect(() => {
    committedOptionsRef.current = table.options
  })
  const isResizing = !!readDataGridState(table).columnResizing?.isResizingColumn

  const publishedRef = useRef<{
    stateInputs: unknown[]
    callbackInputs: unknown[]
    value: DataGridContextProps<TData>
  } | null>(null)

  let published = publishedRef.current

  if (!published || !isResizing) {
    const stateInputs = getDataGridStateInputs(table, props, autoSize)
    const callbackInputs = getDataGridCallbackInputs(props)

    const stateChanged =
      !published || !isSameDataGridInputs(published.stateInputs, stateInputs)

    const callbacksChanged =
      !published ||
      !isSameDataGridInputs(published.callbackInputs, callbackInputs)

    if (published && !stateChanged && callbacksChanged && !hasMemoizedOptions) {
      published.callbackInputs = callbackInputs
    } else if (stateChanged || callbacksChanged) {
      published = {
        stateInputs,
        callbackInputs,
        value: {
          get props() {
            return latestRef.current.props
          },
          get table() {
            return latestRef.current.table
          },
          get i18n() {
            return latestRef.current.i18n
          },
          recordCount: props.recordCount,
          isLoading: props.isLoading || false,
          gridId,
          autoSize,
        },
      }

      // react-doctor-disable-next-line react-doctor/no-ref-current-in-render -- the publish memo is computed during render by design; deferring it drops the update.
      publishedRef.current = published
    }
  }

  const value = published!.value

  return (
    <DataGridContext.Provider value={value}>
      {children}
    </DataGridContext.Provider>
  )
}

function DataGrid<TFeatures extends TableFeatures, TData extends object>({
  children,
  table,
  ...props
}: DataGridProps<TFeatures, TData>) {
  const defaultProps: Partial<DataGridProps<TFeatures, TData>> = {
    loadingMode: 'skeleton',
    tableLayout: {
      dense: false,
      cellBorder: false,
      rowBorder: true,
      rowRounded: false,
      stripped: false,
      headerSticky: false,
      headerBackground: false,
      footerBackground: false,
      headerBorder: true,
      width: 'fixed',
      columnsVisibility: false,
      columnsResizable: false,

      columnsPinnable: false,
      columnsMovable: false,
      columnsDraggable: false,
      rowsDraggable: false,
      rowsPinnable: false,
      cellSelection: false,
      cellFillHandle: false,
    },
    tableClassNames: {
      base: '',
      header: '',
      headerRow: '',

      headerSticky: 'sticky top-0 z-40 bg-bg/90 backdrop-blur-xs',
      body: '',
      bodyRow: '',
      footer: '',
      edgeCell: '',
    },
  }

  const mergedProps: DataGridProps<TFeatures, TData> = {
    ...defaultProps,
    ...props,
    tableLayout: {
      ...defaultProps.tableLayout,
      ...props.tableLayout,
    },
    tableClassNames: {
      ...defaultProps.tableClassNames,
      ...props.tableClassNames,
    },
  }

  if (!table) {
    throw new Error('DataGrid requires a "table" prop')
  }

  const ownedTable: unknown = table
  // SAFETY: no runtime change - `table` is the same object; the assertion only

  const internalTable = ownedTable as DataGridTableInstance<TData>
  const internalProps: DataGridLayoutProps<TData> = mergedProps

  return (
    <DataGridProvider table={internalTable} {...internalProps}>
      {children}
    </DataGridProvider>
  )
}

function DataGridContainer({
  children,
  className,
}: {
  children: ReactNode
  className?: string

  border?: boolean
}) {
  return (
    <div
      data-slot="data-grid"

      className={cn('relative w-full overflow-hidden', className)}
    >
      {children}
    </div>
  )
}

export {
  useDataGrid,
  useDataGridAtom,
  DataGridProvider,
  DataGrid,
  DataGridContainer,
}
