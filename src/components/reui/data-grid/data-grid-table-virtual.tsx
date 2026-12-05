'use client'

'use no memo'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  useDataGrid,
  useDataGridAtom,
} from '#/components/reui/data-grid/data-grid'
import type {
  DataGridFeatures,
  DataGridLayoutProps,
  DataGridTableInstance,
} from '#/components/reui/data-grid/data-grid'
import {
  DataGridTableAddRow,
  DataGridTableBase,
  DataGridTableBodyRowSkeleton,
  DataGridTableBodyRowSkeletonCell,
  DataGridTableBody,
  DataGridTableEmpty,
  DataGridTableFillBodyCell,
  DataGridTableFillHeadCell,
  DataGridTableFoot,
  DataGridTableHead,
  DataGridTableHeadRow,
  DataGridTableHeadRowCell,
  DataGridTableHeadRowCellResize,
  DataGridTableRenderedRow,
  DataGridTableRowSpacer,
  DataGridTableViewport,
  getDataGridHeadCellResizeHeader,
  getDataGridScrollAreaViewport,
  getDataGridTableMergedHeaderGroups,
  getDataGridTableRowSections,
  getPinningStyles,
  hasDataGridTableRightPinnedColumns,
  renderDataGridTableHeadCellContent,
} from '#/components/reui/data-grid/data-grid-table'
import type { Column, Row } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import type {
  VirtualItem,
  Virtualizer,
  VirtualizerOptions,
} from '@tanstack/react-virtual'
import { cn } from '#/lib/utils'

import { Skeleton } from '#/components/ui/skeleton'
import { Spinner } from '#/components/ui/spinner'

type DataGridTableVirtualScrollElements = {
  containerElement: HTMLDivElement | null
  scrollElement: HTMLElement | null
}

type DataGridTableVirtualizerInstance = Virtualizer<
  HTMLElement,
  HTMLTableRowElement
>

type DataGridTableVirtualScrollAlignment = 'auto' | 'center' | 'start' | 'end'

type DataGridTableScrollToTarget = {
  scrollTop: number
  scrollTo?: (options: ScrollToOptions) => void
}

interface DataGridTableColumnVirtualizerOptions {
  enabled?: boolean
  overscan?: number
}

type DataGridTableColumnScrollRequest = {
  align: DataGridTableVirtualScrollAlignment
  behavior: ScrollBehavior
  columnId: string | undefined
  columnIndex: number
  scrollElement: HTMLElement
}

function readDataGridTableState<TData extends object>(
  table: DataGridTableInstance<TData>,
): Partial<DataGridTableInstance<TData>['state']> {
  return table.state
}

function isSameDataGridTableColumnScrollRequest(
  previous: DataGridTableColumnScrollRequest | null,
  next: DataGridTableColumnScrollRequest,
) {
  return (
    previous?.align === next.align &&
    previous.behavior === next.behavior &&
    previous.columnId === next.columnId &&
    previous.columnIndex === next.columnIndex &&
    previous.scrollElement === next.scrollElement
  )
}

type DataGridTableVirtualScrollRequest = {
  align: DataGridTableVirtualScrollAlignment
  behavior: ScrollBehavior
  containerElement: HTMLDivElement
  headerSticky: boolean
  isVirtualizationEnabled: boolean
  rowId: string | undefined
  rowIndex: number
  scrollElement: HTMLElement
}

function isSameDataGridTableScrollRequest(
  previous: DataGridTableVirtualScrollRequest | null,
  next: DataGridTableVirtualScrollRequest,
) {
  return (
    previous?.align === next.align &&
    previous.behavior === next.behavior &&
    previous.containerElement === next.containerElement &&
    previous.headerSticky === next.headerSticky &&
    previous.isVirtualizationEnabled === next.isVirtualizationEnabled &&
    previous.rowId === next.rowId &&
    previous.rowIndex === next.rowIndex &&
    previous.scrollElement === next.scrollElement
  )
}

function getDataGridTableScrollTarget({
  align,
  clientHeight,
  rowBottom,
  rowHeight,
  rowTop,
  scrollHeight,
  scrollTop,
  viewportTopOffset = 0,
}: {
  align: DataGridTableVirtualScrollAlignment
  clientHeight: number
  rowBottom: number
  rowHeight: number
  rowTop: number
  scrollHeight: number
  scrollTop: number
  viewportTopOffset?: number
}) {
  const visibleHeight = Math.max(0, clientHeight - viewportTopOffset)
  const viewportTop = scrollTop + viewportTopOffset
  const viewportBottom = scrollTop + clientHeight

  const targetTop =
    align === 'auto'
      ? rowTop < viewportTop
        ? rowTop - viewportTopOffset
        : rowBottom > viewportBottom
          ? rowBottom - clientHeight
          : null
      : align === 'start'
        ? rowTop - viewportTopOffset
        : align === 'end'
          ? rowBottom - clientHeight
          : rowTop -
            viewportTopOffset -
            Math.max(0, (visibleHeight - rowHeight) / 2)

  if (targetTop === null) return null

  return Math.min(
    Math.max(0, targetTop),
    Math.max(0, scrollHeight - clientHeight),
  )
}

function getDataGridTableHeaderOffset({
  containerElement,
  headerSticky,
  scrollElement,
}: {
  containerElement: HTMLDivElement
  headerSticky: boolean
  scrollElement: HTMLElement
}) {
  if (!headerSticky) return 0

  const headerElement = containerElement.querySelector<HTMLElement>(
    ':scope > [data-slot="data-grid-table"] > thead',
  )

  if (!headerElement) return 0

  const scrollRect = scrollElement.getBoundingClientRect()
  const headerRect = headerElement.getBoundingClientRect()
  const headerBottomOffset = headerRect.bottom - scrollRect.top

  const overlapsViewportTop =
    headerRect.top <= scrollRect.top + 0.5 && headerBottomOffset > 0

  if (!overlapsViewportTop) return 0

  return Math.min(scrollElement.clientHeight, Math.max(0, headerBottomOffset))
}

function scrollDataGridTableToOffset({
  behavior,
  scrollElement,
  targetTop,
  virtualizer,
}: {
  behavior: ScrollBehavior
  scrollElement: DataGridTableScrollToTarget
  targetTop: number
  virtualizer?: DataGridTableVirtualizerInstance
}) {
  if (virtualizer) {
    virtualizer.scrollToOffset(targetTop, { align: 'start', behavior })
  } else if (scrollElement.scrollTo) {
    scrollElement.scrollTo({ behavior, top: targetTop })
  } else {
    scrollElement.scrollTop = targetTop
  }
}

function scrollDataGridTableRowIntoView({
  align,
  behavior,
  cancelPendingScroll = false,
  containerElement,
  headerSticky,
  rowIndex,
  scrollElement,
  virtualizer,
}: {
  align: DataGridTableVirtualScrollAlignment
  behavior: ScrollBehavior
  cancelPendingScroll?: boolean
  containerElement: HTMLDivElement | null
  headerSticky: boolean
  rowIndex: number
  scrollElement: HTMLElement | null
  virtualizer?: DataGridTableVirtualizerInstance
}) {
  if (!containerElement || !scrollElement) return false

  const rowElement = containerElement.querySelector<HTMLTableRowElement>(
    `:scope > [data-slot="data-grid-table"] > tbody > tr[data-index="${rowIndex}"]`,
  )

  if (!rowElement) return false

  const scrollRect = scrollElement.getBoundingClientRect()
  const rowRect = rowElement.getBoundingClientRect()

  const viewportTopOffset = getDataGridTableHeaderOffset({
    containerElement,
    headerSticky,
    scrollElement,
  })

  const rowTop = scrollElement.scrollTop + rowRect.top - scrollRect.top
  const rowBottom = scrollElement.scrollTop + rowRect.bottom - scrollRect.top

  const targetTop = getDataGridTableScrollTarget({
    align,
    clientHeight: scrollElement.clientHeight,
    rowBottom,
    rowHeight: rowRect.height || rowElement.offsetHeight,
    rowTop,
    scrollHeight: scrollElement.scrollHeight,
    scrollTop: scrollElement.scrollTop,
    viewportTopOffset,
  })

  if (
    targetTop === null ||
    Math.abs(targetTop - scrollElement.scrollTop) < 0.5
  ) {
    if (cancelPendingScroll) {
      scrollDataGridTableToOffset({
        behavior: 'auto',
        scrollElement,
        targetTop: scrollElement.scrollTop,
        virtualizer,
      })
    }

    return true
  }

  scrollDataGridTableToOffset({
    behavior,
    scrollElement,
    targetTop,
    virtualizer,
  })

  return true
}

type DataGridTableVirtualizerOptions<TData extends object> = Omit<
  VirtualizerOptions<HTMLElement, HTMLTableRowElement>,
  'count' | 'estimateSize' | 'getItemKey' | 'getScrollElement'
> & {
  estimateSize?: (index: number, row: Row<DataGridFeatures, TData>) => number
  getItemKey?: (
    index: number,
    row: Row<DataGridFeatures, TData>,
  ) => string | number
  getScrollElement?: (
    elements: DataGridTableVirtualScrollElements,
  ) => HTMLElement | null
}

interface DataGridTableVirtualProps<TData extends object> {
  height?: number | string
  estimateSize?: number
  overscan?: number

  scrollBehavior?: ScrollBehavior

  scrollToRowAlign?: DataGridTableVirtualScrollAlignment

  scrollToRowIndex?: number

  columnVirtualizerOptions?: DataGridTableColumnVirtualizerOptions

  scrollToColumnAlign?: DataGridTableVirtualScrollAlignment

  scrollToColumnIndex?: number
  footerContent?: ReactNode
  renderHeader?: boolean
  onFetchMore?: () => void
  isFetchingMore?: boolean
  hasMore?: boolean
  fetchMoreOffset?: number
  virtualizerOptions?: DataGridTableVirtualizerOptions<TData>
}

interface VirtualBodyProps<TData extends object> {
  table: DataGridTableInstance<TData>
  topRows: Row<DataGridFeatures, TData>[]
  centerRows: Row<DataGridFeatures, TData>[]
  bottomRows: Row<DataGridFeatures, TData>[]
  virtualItems: VirtualItem[]
  totalSize: number
  isVirtualizationEnabled: boolean
  isInfiniteMode: boolean
  isFetchingMore: boolean
  hasMore?: boolean
  loadingMoreMessage: ReactNode
  allRowsLoadedMessage: ReactNode
  measureRowRef?: (element: HTMLTableRowElement | null) => void
  centerColumnWindow?: { start: number; end: number }
}

function DataGridTableVirtualPinnedPlaceholderCell<TData extends object>({
  column,
}: {
  column: Column<DataGridFeatures, TData, unknown>
}) {
  const { props } = useDataGrid()
  const isPinned = column.getIsPinned()

  const isLastStartPinned =
    isPinned === 'start' && column.getIsLastColumn('start')

  const isFirstEndPinned = isPinned === 'end' && column.getIsFirstColumn('end')

  return (
    <td
      aria-hidden="true"
      style={{
        ...(props.tableLayout?.columnsPinnable &&
          column.getCanPin() &&
          getPinningStyles(column)),
        ...(props.tableLayout?.columnsResizable && {
          width: `calc(var(--col-${column.id}-size) * 1px)`,
        }),
      }}
      data-pinned={isPinned || undefined}
      data-last-col={
        isLastStartPinned ? 'start' : isFirstEndPinned ? 'end' : undefined
      }
      className={cn(
        'p-0',

        isNarrowPaneColumn(column) && 'hide-in-narrow-pane',
        props.tableLayout?.cellBorder && 'border-e',
        props.tableLayout?.columnsPinnable &&
          column.getCanPin() &&
          'data-pinned:isolate data-pinned:bg-[color:var(--data-grid-surface,var(--data-grid-card-surface,var(--background)))] [&[data-pinned=end][data-last-col=end]]:shadow-[inset_calc(1px*var(--data-grid-dir,1))_0_0_0_var(--border)] [&[data-pinned=start][data-last-col=start]]:shadow-[inset_calc(-1px*var(--data-grid-dir,1))_0_0_0_var(--border)]',
      )}
    />
  )
}

function isNarrowPaneColumn<TData extends object>(
  column: Column<DataGridFeatures, TData, unknown>,
): boolean {
  return Boolean(
    column.columnDef.meta?.cellClassName?.includes('hide-in-narrow-pane'),
  )
}

function DataGridTableVirtualUtilityRow<TData extends object>({
  table,
  children,
  centerCellClassName,
  centerCellStyle,
  rowClassName,
  ariaHidden,
}: {
  table: DataGridTableInstance<TData>
  children: ReactNode
  centerCellClassName?: string
  centerCellStyle?: CSSProperties
  rowClassName?: string
  ariaHidden?: boolean
}) {
  const { props } = useDataGrid()
  const leftVisibleColumns = table.getStartVisibleLeafColumns()
  const centerVisibleColumns = table.getCenterVisibleLeafColumns()
  const rightVisibleColumns = table.getEndVisibleLeafColumns()
  const hasRightPinnedColumns = hasDataGridTableRightPinnedColumns(table)

  const narrowPaneColumns = centerVisibleColumns.filter(isNarrowPaneColumn)

  return (
    <tr aria-hidden={ariaHidden || undefined} className={rowClassName}>
      {leftVisibleColumns.map((column) => (
        <DataGridTableVirtualPinnedPlaceholderCell
          column={column}
          key={column.id}
        />
      ))}
      <td
        colSpan={Math.max(
          centerVisibleColumns.length - narrowPaneColumns.length,
          1,
        )}
        className={centerCellClassName}
        style={centerCellStyle}
      >
        {children}
      </td>
      {narrowPaneColumns.map((column) => (
        <td
          key={column.id}
          aria-hidden="true"
          className="hide-in-narrow-pane p-0"
        />
      ))}
      {props.tableLayout?.columnsResizable && hasRightPinnedColumns ? (
        <DataGridTableFillBodyCell />
      ) : null}
      {rightVisibleColumns.map((column) => (
        <DataGridTableVirtualPinnedPlaceholderCell
          column={column}
          key={column.id}
        />
      ))}
      {props.tableLayout?.columnsResizable && !hasRightPinnedColumns ? (
        <DataGridTableFillBodyCell />
      ) : null}
    </tr>
  )
}

function DataGridTableVirtualSpacer<TData extends object>({
  table,
  height,
}: {
  table: DataGridTableInstance<TData>
  height: number
}) {
  if (height <= 0) return null

  return (
    <DataGridTableVirtualUtilityRow
      table={table}
      ariaHidden
      centerCellClassName="p-0"
      centerCellStyle={{ height, padding: 0 }}
    >
      {null}
    </DataGridTableVirtualUtilityRow>
  )
}

function DataGridTableVirtualStatusRow<TData extends object>({
  table,
  children,
  className,
}: {
  table: DataGridTableInstance<TData>
  children: ReactNode
  className?: string
}) {
  return (
    <DataGridTableVirtualUtilityRow
      table={table}
      centerCellClassName={cn(
        'text-fg-muted py-4 text-center text-body',
        className,
      )}
    >
      {children}
    </DataGridTableVirtualUtilityRow>
  )
}

// SAFETY: `memo` keeps the component's props but drops its generic parameter,

const MemoizedRenderedRow = memo(
  DataGridTableRenderedRow,
  (prev, next) =>
    prev.row === next.row &&
    prev.rowIndex === next.rowIndex &&
    prev.rowRef === next.rowRef &&
    prev.pinnedBoundary === next.pinnedBoundary &&
    prev.centerWindow?.start === next.centerWindow?.start &&
    prev.centerWindow?.end === next.centerWindow?.end,
) as typeof DataGridTableRenderedRow

const SKELETON_ROW_COUNT = 8

const SKELETON_WIDTHS = ['w-16', 'w-40', 'w-24', 'w-32', 'w-20', 'w-28']

function DataGridTableVirtualSkeletonRows<TData extends object>({
  table,
}: {
  table: DataGridTableInstance<TData>
}) {
  const columns = [
    ...table.getStartVisibleLeafColumns(),
    ...table.getCenterVisibleLeafColumns(),
    ...table.getEndVisibleLeafColumns(),
  ]

  const { i18n } = useDataGrid()

  return (
    <>
      {Array.from({ length: SKELETON_ROW_COUNT }).map((_, rowIndex) => (
        <DataGridTableBodyRowSkeleton key={rowIndex}>
          {columns.map((column, columnIndex) => (
            <DataGridTableBodyRowSkeletonCell column={column} key={column.id}>
              <Skeleton
                className={cn(
                  'h-3',
                  SKELETON_WIDTHS[
                    (columnIndex + rowIndex) % SKELETON_WIDTHS.length
                  ],
                )}
              />
            </DataGridTableBodyRowSkeletonCell>
          ))}
        </DataGridTableBodyRowSkeleton>
      ))}
      <tr>
        <td className="sr-only">{i18n.labels.loading}</td>
      </tr>
    </>
  )
}

type DataGridColumnVirtualizerScroll = {
  scrollToIndex: (
    index: number,
    options: {
      align: DataGridTableVirtualScrollAlignment
      behavior: ScrollBehavior
    },
  ) => void
}

function runDataGridColumnScrollEffect<TData extends object>({
  columnVirtualizationActive,
  scrollToColumnIndex,
  centerVisibleColumns,
  viewportElements,
  scrollToColumnAlign,
  scrollBehavior,
  columnVirtualizer,
  lastRequestRef,
}: {
  columnVirtualizationActive: boolean
  scrollToColumnIndex: number | undefined
  centerVisibleColumns: Column<DataGridFeatures, TData, unknown>[]
  viewportElements: DataGridTableVirtualScrollElements
  scrollToColumnAlign: DataGridTableVirtualScrollAlignment
  scrollBehavior: ScrollBehavior
  columnVirtualizer: DataGridColumnVirtualizerScroll
  lastRequestRef: { current: DataGridTableColumnScrollRequest | null }
}) {
  if (
    !columnVirtualizationActive ||
    scrollToColumnIndex === undefined ||
    scrollToColumnIndex < 0 ||
    scrollToColumnIndex >= centerVisibleColumns.length ||
    !viewportElements.scrollElement
  ) {
    return
  }

  const request: DataGridTableColumnScrollRequest = {
    align: scrollToColumnAlign,
    behavior: scrollBehavior,
    columnId: centerVisibleColumns[scrollToColumnIndex]?.id,
    columnIndex: scrollToColumnIndex,
    scrollElement: viewportElements.scrollElement,
  }

  if (isSameDataGridTableColumnScrollRequest(lastRequestRef.current, request)) {
    return
  }

  lastRequestRef.current = request
  columnVirtualizer.scrollToIndex(scrollToColumnIndex, {
    align: scrollToColumnAlign,
    behavior: scrollBehavior === 'smooth' ? 'smooth' : 'auto',
  })
}

function runDataGridRowScrollEffect({
  scrollToRowIndex,
  centerRowCount,
  pendingScrollToRowIndexRef,
  lastScrollRequestRef,
  resolveScrollElement,
  containerElement,
  isVirtualizationEnabled,
  virtualizer,
  headerSticky,
  scrollToRowAlign,
  scrollBehavior,
  scrollToRowId,
}: {
  scrollToRowIndex: number | undefined
  centerRowCount: number
  pendingScrollToRowIndexRef: { current: number | null }
  lastScrollRequestRef: { current: DataGridTableVirtualScrollRequest | null }
  resolveScrollElement: () => HTMLElement | null
  containerElement: HTMLDivElement | null
  isVirtualizationEnabled: boolean
  virtualizer: DataGridTableVirtualizerInstance
  headerSticky: boolean
  scrollToRowAlign: DataGridTableVirtualScrollAlignment
  scrollBehavior: ScrollBehavior
  scrollToRowId: string | undefined
}) {
  const previousRequest = lastScrollRequestRef.current

  if (
    scrollToRowIndex === undefined ||
    scrollToRowIndex < 0 ||
    scrollToRowIndex >= centerRowCount
  ) {
    pendingScrollToRowIndexRef.current = null
    lastScrollRequestRef.current = null

    if (previousRequest) {
      const scrollElement = resolveScrollElement()

      if (scrollElement) {
        scrollDataGridTableToOffset({
          behavior: 'auto',
          scrollElement,
          targetTop: scrollElement.scrollTop,
          virtualizer: isVirtualizationEnabled ? virtualizer : undefined,
        })
      }
    }

    return
  }

  const scrollElement = resolveScrollElement()

  if (!containerElement || !scrollElement) return

  const nextRequest: DataGridTableVirtualScrollRequest = {
    align: scrollToRowAlign,
    behavior: scrollBehavior,
    containerElement,
    headerSticky,
    isVirtualizationEnabled,
    rowId: scrollToRowId,
    rowIndex: scrollToRowIndex,
    scrollElement,
  }

  if (isSameDataGridTableScrollRequest(previousRequest, nextRequest)) return

  pendingScrollToRowIndexRef.current = null

  const rowWasHandled = scrollDataGridTableRowIntoView({
    align: scrollToRowAlign,
    behavior: scrollBehavior,
    cancelPendingScroll: previousRequest !== null,
    containerElement,
    headerSticky,
    rowIndex: scrollToRowIndex,
    scrollElement,
    virtualizer: isVirtualizationEnabled ? virtualizer : undefined,
  })

  if (rowWasHandled) {
    lastScrollRequestRef.current = nextRequest

    return
  }

  if (!isVirtualizationEnabled) return

  pendingScrollToRowIndexRef.current = scrollToRowIndex
  lastScrollRequestRef.current = nextRequest
  virtualizer.scrollToIndex(scrollToRowIndex, {
    align: scrollToRowAlign,
    behavior: scrollBehavior,
  })
}

function runDataGridPendingRowScrollEffect({
  isVirtualizationEnabled,
  scrollToRowIndex,
  pendingScrollToRowIndexRef,
  hasScrollToRowVirtualItem,
  scrollToRowAlign,
  containerElement,
  headerSticky,
  resolveScrollElement,
  virtualizer,
}: {
  isVirtualizationEnabled: boolean
  scrollToRowIndex: number | undefined
  pendingScrollToRowIndexRef: { current: number | null }
  hasScrollToRowVirtualItem: boolean
  scrollToRowAlign: DataGridTableVirtualScrollAlignment
  containerElement: HTMLDivElement | null
  headerSticky: boolean
  resolveScrollElement: () => HTMLElement | null
  virtualizer: DataGridTableVirtualizerInstance
}) {
  if (
    !isVirtualizationEnabled ||
    scrollToRowIndex === undefined ||
    pendingScrollToRowIndexRef.current !== scrollToRowIndex ||
    !hasScrollToRowVirtualItem
  ) {
    return
  }

  const rowWasHandled = scrollDataGridTableRowIntoView({
    align: scrollToRowAlign,
    behavior: 'auto',
    cancelPendingScroll: true,
    containerElement,
    headerSticky,
    rowIndex: scrollToRowIndex,
    scrollElement: resolveScrollElement(),
    virtualizer,
  })

  if (rowWasHandled) pendingScrollToRowIndexRef.current = null
}

function runDataGridFetchMoreEffect({
  isVirtualizationEnabled,
  onFetchMore,
  hasMore,
  isFetchingMore,
  virtualItems,
  centerRowCount,
  fetchMoreFiredAtCountRef,
  resolvedFetchMoreOffset,
}: {
  isVirtualizationEnabled: boolean
  onFetchMore: (() => void) | undefined
  hasMore: boolean | undefined
  isFetchingMore: boolean
  virtualItems: VirtualItem[]
  centerRowCount: number
  fetchMoreFiredAtCountRef: { current: number | null }
  resolvedFetchMoreOffset: number
}) {
  if (
    !isVirtualizationEnabled ||
    !onFetchMore ||
    hasMore === false ||
    isFetchingMore
  )
    return

  const lastItem = virtualItems.at(-1)

  if (!lastItem) return

  if (fetchMoreFiredAtCountRef.current === centerRowCount) return

  if (lastItem.index >= centerRowCount - 1 - resolvedFetchMoreOffset) {
    fetchMoreFiredAtCountRef.current = centerRowCount
    onFetchMore()
  }
}

function useDataGridColumnScrollEffect<TData extends object>(
  args: Parameters<typeof runDataGridColumnScrollEffect<TData>>[0],
) {
  useEffect(() => {
    runDataGridColumnScrollEffect(args)
  }, [
    args,
    args.columnVirtualizationActive,
    args.columnVirtualizer,
    args.centerVisibleColumns,
    args.scrollToColumnAlign,
    args.scrollToColumnIndex,
    args.scrollBehavior,
    args.viewportElements.scrollElement,
  ])
}

function useDataGridRowScrollEffect(
  args: Parameters<typeof runDataGridRowScrollEffect>[0],
) {
  useEffect(() => {
    runDataGridRowScrollEffect(args)
  }, [args])
}

function useDataGridPendingRowScrollEffect(
  args: Parameters<typeof runDataGridPendingRowScrollEffect>[0],
) {
  useEffect(() => {
    runDataGridPendingRowScrollEffect(args)
  }, [
    args,
    args.isVirtualizationEnabled,
    args.headerSticky,
    args.resolveScrollElement,
    args.scrollToRowAlign,
    args.scrollToRowIndex,
    args.hasScrollToRowVirtualItem,
    args.virtualizer,
    args.containerElement,
  ])
}

function useDataGridFetchMoreEffect(
  args: Parameters<typeof runDataGridFetchMoreEffect>[0],
) {
  useEffect(() => {
    runDataGridFetchMoreEffect(args)
  }, [
    args,
    args.centerRowCount,
    args.hasMore,
    args.isFetchingMore,
    args.isVirtualizationEnabled,
    args.onFetchMore,
    args.resolvedFetchMoreOffset,
    args.virtualItems,
  ])
}

function DataGridTableVirtualBody<TData extends object>({
  table,
  topRows,
  centerRows,
  bottomRows,
  virtualItems,
  totalSize,
  isVirtualizationEnabled,
  isInfiniteMode,
  isFetchingMore,
  hasMore,
  loadingMoreMessage,
  allRowsLoadedMessage,
  measureRowRef,
  centerColumnWindow,
}: VirtualBodyProps<TData>) {
  const { isLoading } = useDataGrid()

  return renderDataGridVirtualBody({
    table,
    topRows,
    centerRows,
    bottomRows,
    virtualItems,
    totalSize,
    isVirtualizationEnabled,
    isInfiniteMode,
    isFetchingMore,
    hasMore,
    loadingMoreMessage,
    allRowsLoadedMessage,
    measureRowRef,
    centerColumnWindow,
    isLoading,
  })
}

function renderDataGridVirtualBody<TData extends object>(
  props: VirtualBodyProps<TData> & { isLoading: boolean },
) {
  const {
    table,
    topRows,
    centerRows,
    bottomRows,
    virtualItems,
    totalSize,
    isVirtualizationEnabled,
    isInfiniteMode,
    isFetchingMore,
    hasMore,
    loadingMoreMessage,
    allRowsLoadedMessage,
    measureRowRef,
    centerColumnWindow,
    isLoading,
  } = props

  const totalRows = topRows.length + centerRows.length + bottomRows.length

  if (!totalRows) {
    if (isLoading) return <DataGridTableVirtualSkeletonRows table={table} />

    return <DataGridTableEmpty />
  }

  const hasCenterRows = centerRows.length > 0
  const showFetchingRow = isInfiniteMode && isFetchingMore
  const showCompleteRow = isInfiniteMode && hasMore === false && totalRows > 0
  const hasMiddleSection = hasCenterRows || showFetchingRow || showCompleteRow

  const leadingSpacerHeight =
    isVirtualizationEnabled && hasCenterRows && virtualItems.length > 0
      ? (virtualItems[0]?.start ?? 0)
      : 0

  const trailingSpacerHeight =
    isVirtualizationEnabled && hasCenterRows && virtualItems.length > 0
      ? Math.max(
          0,
          totalSize - (virtualItems[virtualItems.length - 1]?.end ?? 0),
        )
      : 0

  const renderedRows: ReactNode[] = []

  topRows.forEach((row, index) => {
    renderedRows.push(
      <MemoizedRenderedRow
        key={row.id}
        row={row}
        centerWindow={centerColumnWindow}
        pinnedBoundary={
          index === topRows.length - 1 && hasMiddleSection ? 'top' : undefined
        }
      />,
    )
  })

  if (isVirtualizationEnabled) {
    if (leadingSpacerHeight > 0) {
      renderedRows.push(
        <DataGridTableVirtualSpacer
          key="virtual-spacer-start"
          table={table}
          height={leadingSpacerHeight}
        />,
      )
    }

    virtualItems.forEach((virtualRow) => {
      const row = centerRows.at(virtualRow.index)

      if (!row) return

      renderedRows.push(
        <MemoizedRenderedRow
          key={row.id}
          row={row}
          rowRef={measureRowRef}
          rowIndex={virtualRow.index}
          centerWindow={centerColumnWindow}
        />,
      )
    })

    if (trailingSpacerHeight > 0) {
      renderedRows.push(
        <DataGridTableVirtualSpacer
          key="virtual-spacer-end"
          table={table}
          height={trailingSpacerHeight}
        />,
      )
    }
  } else {
    centerRows.forEach((row, rowIndex) => {
      renderedRows.push(
        <MemoizedRenderedRow
          key={row.id}
          row={row}
          rowIndex={rowIndex}
          centerWindow={centerColumnWindow}
        />,
      )
    })
  }

  if (showFetchingRow) {
    renderedRows.push(
      <DataGridTableVirtualStatusRow key="virtual-status-loading" table={table}>
        <div className="flex items-center justify-center gap-2">
          <Spinner size={16} className="opacity-60" />
          {loadingMoreMessage}
        </div>
      </DataGridTableVirtualStatusRow>,
    )
  }

  if (showCompleteRow) {
    renderedRows.push(
      <DataGridTableVirtualStatusRow
        key="virtual-status-complete"
        table={table}
        className="py-3 text-label"
      >
        {allRowsLoadedMessage}
      </DataGridTableVirtualStatusRow>,
    )
  }

  bottomRows.forEach((row, index) => {
    renderedRows.push(
      <MemoizedRenderedRow
        key={row.id}
        row={row}
        centerWindow={centerColumnWindow}
        pinnedBoundary={
          index === 0 && (topRows.length > 0 || hasMiddleSection)
            ? 'bottom'
            : undefined
        }
      />,
    )
  })

  return <>{renderedRows}</>
}

// SAFETY: as above - the cast restores the generic props signature `memo`

const MemoizedVirtualBody = memo(
  DataGridTableVirtualBody,
  (_prev, next) =>
    !!readDataGridTableState(next.table).columnResizing?.isResizingColumn ||
    next.table._isSelectingCells === true,
) as typeof DataGridTableVirtualBody

function renderDataGridVirtualHeader<TData extends object>({
  renderHeader,
  mergedHeaderGroups,
  props,
  centerColumnWindow,
  hasRightPinnedColumns,
  centerVisibleColumns,
}: {
  renderHeader: boolean
  mergedHeaderGroups: ReturnType<
    typeof getDataGridTableMergedHeaderGroups<TData>
  >
  props: DataGridLayoutProps<TData>
  centerColumnWindow: { start: number; end: number } | undefined
  hasRightPinnedColumns: boolean
  centerVisibleColumns: Column<DataGridFeatures, TData, unknown>[]
}) {
  if (!renderHeader) return null

  return (
    <DataGridTableHead>
      {mergedHeaderGroups.map((headerGroup, rowIndex) => {
        const fillHeadCell =
          props.tableLayout?.columnsResizable && rowIndex === 0 ? (
            <DataGridTableFillHeadCell rowSpan={mergedHeaderGroups.length} />
          ) : null

        const renderHeadCell = (
          header: (typeof headerGroup.startHeaders)[number],
        ) => {
          const coveredHeaders = headerGroup.coveredHeaders.get(header.id)

          const resizeHeader = getDataGridHeadCellResizeHeader(
            header,
            coveredHeaders,
          )

          return (
            <DataGridTableHeadRowCell
              header={header}
              coveredHeaders={coveredHeaders}
              key={header.id}
            >
              {renderDataGridTableHeadCellContent(header)}
              {props.tableLayout?.columnsResizable &&
                resizeHeader.column.getCanResize() && (
                  <DataGridTableHeadRowCellResize header={resizeHeader} />
                )}
            </DataGridTableHeadRowCell>
          )
        }

        return (
          <DataGridTableHeadRow key={headerGroup.id} rowId={headerGroup.id}>
            {centerColumnWindow
              ? headerGroup.startHeaders.map(renderHeadCell)
              : null}
            {centerColumnWindow && centerColumnWindow.start > 0 ? (
              <th
                aria-hidden="true"
                data-col-spacer="start"
                colSpan={centerColumnWindow.start}
                className="p-0"
              />
            ) : null}
            {centerColumnWindow
              ? headerGroup.centerHeaders
                  .slice(centerColumnWindow.start, centerColumnWindow.end + 1)
                  .map(renderHeadCell)
              : null}
            {centerColumnWindow &&
            centerVisibleColumns.length - 1 - centerColumnWindow.end > 0 ? (
              <th
                aria-hidden="true"
                data-col-spacer="end"
                colSpan={
                  centerVisibleColumns.length - 1 - centerColumnWindow.end
                }
                className="p-0"
              />
            ) : null}
            {!centerColumnWindow &&
              [...headerGroup.startHeaders, ...headerGroup.centerHeaders].map(
                renderHeadCell,
              )}
            {hasRightPinnedColumns ? fillHeadCell : null}
            {headerGroup.endHeaders.map(renderHeadCell)}
            {!hasRightPinnedColumns ? fillHeadCell : null}
          </DataGridTableHeadRow>
        )
      })}
    </DataGridTableHead>
  )
}

function DataGridTableVirtual<TData extends object>({
  height,
  estimateSize = 48,
  overscan = 10,
  scrollBehavior = 'auto',
  scrollToRowAlign = 'auto',
  scrollToRowIndex,
  columnVirtualizerOptions,
  scrollToColumnAlign = 'auto',
  scrollToColumnIndex,
  footerContent,
  renderHeader = true,
  onFetchMore,
  isFetchingMore = false,
  hasMore,
  fetchMoreOffset = 0,
  virtualizerOptions,
}: DataGridTableVirtualProps<TData>) {
  const { i18n, table, props } = useDataGrid<TData>()
  const columnSizing = useDataGridAtom(table.atoms.columnSizing)
  const mergedHeaderGroups = getDataGridTableMergedHeaderGroups(table)
  const hasRightPinnedColumns = hasDataGridTableRightPinnedColumns(table)
  const centerVisibleColumns = table.getCenterVisibleLeafColumns()

  const columnVirtualizationActive =
    columnVirtualizerOptions?.enabled === true &&
    props.tableLayout?.width !== 'auto' &&
    mergedHeaderGroups.length === 1 &&
    (mergedHeaderGroups[0]?.headers.every((header) => header.colSpan <= 1) ??
      false) &&
    !mergedHeaderGroups[0]?.coveredHeaders.size

  const { topRows, centerRows, bottomRows } = getDataGridTableRowSections(
    table,
    props.tableLayout?.rowsPinnable,
  )

  const isInfiniteMode = onFetchMore !== undefined

  const [viewportElements, setViewportElements] =
    useState<DataGridTableVirtualScrollElements>({
      containerElement: null,
      scrollElement: null,
    })

  const {
    estimateSize: customEstimateSize,
    getItemKey: customGetItemKey,
    getScrollElement: customGetScrollElement,
    measureElement: customMeasureElement,
    overscan: customOverscan,
    ...virtualizerOptionsRest
  } = virtualizerOptions ?? {}

  const isVirtualizationEnabled = virtualizerOptions?.enabled !== false

  const loadingMoreMessage =
    props.fetchingMoreMessage || props.loadingMessage || i18n.labels.loading

  const allRowsLoadedMessage =
    props.allRowsLoadedMessage || i18n.labels.allRowsLoaded

  const handleViewportRef = useCallback((node: HTMLDivElement | null) => {
    setViewportElements({
      containerElement: node,
      scrollElement: node
        ? (getDataGridScrollAreaViewport(node) ?? node)
        : null,
    })
  }, [])

  const usesExternalScrollArea =
    viewportElements.scrollElement !== null &&
    viewportElements.scrollElement !== viewportElements.containerElement

  const resolveScrollElement = useCallback(() => {
    if (customGetScrollElement) {
      return customGetScrollElement(viewportElements)
    }

    return viewportElements.scrollElement
  }, [customGetScrollElement, viewportElements])

  const resolveItemKey = useCallback(
    (index: number) => {
      const row = centerRows.at(index)

      if (!row) return index

      return customGetItemKey?.(index, row) ?? row.id
    },
    [centerRows, customGetItemKey],
  )

  const resolveEstimateSize = useCallback(
    (index: number) => {
      const row = centerRows.at(index)

      return row
        ? (customEstimateSize?.(index, row) ?? estimateSize)
        : estimateSize
    },
    [centerRows, customEstimateSize, estimateSize],
  )

  const virtualizer = useVirtualizer<HTMLElement, HTMLTableRowElement>({
    count: centerRows.length,
    getScrollElement: resolveScrollElement,
    getItemKey: resolveItemKey,
    estimateSize: resolveEstimateSize,
    overscan: customOverscan ?? overscan,
    measureElement: customMeasureElement,
    ...virtualizerOptionsRest,
  })

  const isRtl = useMemo(
    () =>
      viewportElements.containerElement
        ? getComputedStyle(viewportElements.containerElement).direction ===
          'rtl'
        : false,
    [viewportElements.containerElement],
  )

  const resolveColumnKey = useCallback(
    (index: number) => centerVisibleColumns[index]?.id ?? index,
    [centerVisibleColumns],
  )

  const resolveColumnEstimateSize = useCallback(
    (index: number) => centerVisibleColumns[index]?.getSize() ?? 0,
    [centerVisibleColumns],
  )

  const columnVirtualizer = useVirtualizer({
    horizontal: true,
    isRtl,
    count: columnVirtualizationActive ? centerVisibleColumns.length : 0,
    getScrollElement: resolveScrollElement,
    getItemKey: resolveColumnKey,
    estimateSize: resolveColumnEstimateSize,
    overscan: columnVirtualizerOptions?.overscan ?? 3,
  })

  useEffect(() => {
    if (columnVirtualizationActive) columnVirtualizer.measure()
  }, [
    columnVirtualizationActive,
    columnVirtualizer,
    columnSizing,
    table.state.columnVisibility,
    table.state.columnOrder,
    table.state.columnPinning,
  ])

  const virtualColumns = columnVirtualizationActive
    ? columnVirtualizer.getVirtualItems()
    : []

  const centerColumnWindow =
    columnVirtualizationActive && virtualColumns.length > 0
      ? {
          start: virtualColumns[0].index,
          end: virtualColumns[virtualColumns.length - 1].index,
        }
      : undefined

  const virtualItems = isVirtualizationEnabled
    ? virtualizer.getVirtualItems()
    : []

  const totalSize = isVirtualizationEnabled ? virtualizer.getTotalSize() : 0

  const measureRowRef =
    isVirtualizationEnabled && customMeasureElement
      ? virtualizer.measureElement
      : undefined

  const resolvedFetchMoreOffset = Math.max(0, fetchMoreOffset)

  const scrollToRowId =
    scrollToRowIndex !== undefined
      ? centerRows[scrollToRowIndex]?.id
      : undefined

  const scrollToRowVirtualItem =
    isVirtualizationEnabled && scrollToRowIndex !== undefined
      ? virtualItems.find((item) => item.index === scrollToRowIndex)
      : undefined

  const pendingScrollToRowIndexRef = useRef<number | null>(null)

  const lastScrollRequestRef = useRef<DataGridTableVirtualScrollRequest | null>(
    null,
  )

  const fetchMoreFiredAtCountRef = useRef<number | null>(null)

  const lastColumnScrollRequestRef =
    useRef<DataGridTableColumnScrollRequest | null>(null)

  useDataGridColumnScrollEffect({
    columnVirtualizationActive,
    scrollToColumnIndex,
    centerVisibleColumns,
    viewportElements,
    scrollToColumnAlign,
    scrollBehavior,
    columnVirtualizer,
    lastRequestRef: lastColumnScrollRequestRef,
  })

  useDataGridRowScrollEffect({
    scrollToRowIndex,
    centerRowCount: centerRows.length,
    pendingScrollToRowIndexRef,
    lastScrollRequestRef,
    resolveScrollElement,
    containerElement: viewportElements.containerElement,
    isVirtualizationEnabled,
    virtualizer,
    headerSticky: renderHeader && !!props.tableLayout?.headerSticky,
    scrollToRowAlign,
    scrollBehavior,
    scrollToRowId,
  })

  useDataGridPendingRowScrollEffect({
    isVirtualizationEnabled,
    scrollToRowIndex,
    pendingScrollToRowIndexRef,
    hasScrollToRowVirtualItem: Boolean(scrollToRowVirtualItem),
    scrollToRowAlign,
    containerElement: viewportElements.containerElement,
    headerSticky: renderHeader && !!props.tableLayout?.headerSticky,
    resolveScrollElement,
    virtualizer,
  })

  useDataGridFetchMoreEffect({
    isVirtualizationEnabled,
    onFetchMore,
    hasMore,
    isFetchingMore,
    virtualItems,
    centerRowCount: centerRows.length,
    fetchMoreFiredAtCountRef,
    resolvedFetchMoreOffset,
  })

  const headerNode = useMemo(
    () =>
      renderDataGridVirtualHeader({
        renderHeader,
        mergedHeaderGroups,
        props,
        centerColumnWindow,
        hasRightPinnedColumns,
        centerVisibleColumns,
      }),

    [
      renderHeader,
      table,
      props,
      props.tableLayout,
      centerColumnWindow,
      hasRightPinnedColumns,
      mergedHeaderGroups,
      centerVisibleColumns,
    ],
  )

  return renderDataGridVirtualTable({
    handleViewportRef,
    usesExternalScrollArea,
    height,
    headerNode,
    renderHeader,
    props,
    table,
    topRows,
    centerRows,
    bottomRows,
    virtualItems,
    totalSize,
    isVirtualizationEnabled,
    isInfiniteMode,
    isFetchingMore,
    hasMore,
    loadingMoreMessage,
    allRowsLoadedMessage,
    measureRowRef,
    centerColumnWindow,
    footerContent,
  })
}

function renderDataGridVirtualTable<TData extends object>({
  handleViewportRef,
  usesExternalScrollArea,
  height,
  headerNode,
  renderHeader,
  props,
  table,
  topRows,
  centerRows,
  bottomRows,
  virtualItems,
  totalSize,
  isVirtualizationEnabled,
  isInfiniteMode,
  isFetchingMore,
  hasMore,
  loadingMoreMessage,
  allRowsLoadedMessage,
  measureRowRef,
  centerColumnWindow,
  footerContent,
}: {
  handleViewportRef: (node: HTMLDivElement | null) => void
  usesExternalScrollArea: boolean
  height: number | string | undefined
  headerNode: ReactNode
  renderHeader: boolean
  props: DataGridLayoutProps<TData>
  table: DataGridTableInstance<TData>
  topRows: Row<DataGridFeatures, TData>[]
  centerRows: Row<DataGridFeatures, TData>[]
  bottomRows: Row<DataGridFeatures, TData>[]
  virtualItems: VirtualItem[]
  totalSize: number
  isVirtualizationEnabled: boolean
  isInfiniteMode: boolean
  isFetchingMore: boolean
  hasMore: boolean | undefined
  loadingMoreMessage: ReactNode
  allRowsLoadedMessage: ReactNode
  measureRowRef: ((node: HTMLTableRowElement | null) => void) | undefined
  centerColumnWindow: { start: number; end: number } | undefined
  footerContent: ReactNode
}) {
  return (
    <DataGridTableViewport
      viewportRef={handleViewportRef}
      className={!usesExternalScrollArea ? 'block' : undefined}
      style={
        usesExternalScrollArea
          ? undefined
          : {
              height,
              overflow: 'auto',
              position: 'relative',

              width: 'auto',
            }
      }
    >
      <DataGridTableBase>
        {headerNode}

        {renderHeader &&
          (props.tableLayout?.stripped || !props.tableLayout?.rowBorder) && (
            <DataGridTableRowSpacer />
          )}

        <DataGridTableBody>
          <MemoizedVirtualBody
            table={table}
            topRows={topRows}
            centerRows={centerRows}
            bottomRows={bottomRows}
            virtualItems={virtualItems}
            totalSize={totalSize}
            isVirtualizationEnabled={isVirtualizationEnabled}
            isInfiniteMode={isInfiniteMode}
            isFetchingMore={isFetchingMore}
            hasMore={hasMore}
            loadingMoreMessage={loadingMoreMessage}
            allRowsLoadedMessage={allRowsLoadedMessage}
            measureRowRef={measureRowRef}
            centerColumnWindow={centerColumnWindow}
          />
          {props.appendRow}
          <DataGridTableAddRow />
        </DataGridTableBody>

        {footerContent && (
          <DataGridTableFoot>{footerContent}</DataGridTableFoot>
        )}
      </DataGridTableBase>
    </DataGridTableViewport>
  )
}

export { DataGridTableVirtual }

export type {
  DataGridTableVirtualScrollAlignment,
  DataGridTableVirtualProps,
  DataGridTableVirtualScrollElements,
  DataGridTableVirtualizerOptions,
}
