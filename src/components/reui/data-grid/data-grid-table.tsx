'use no memo'

import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  ReactNode,
  TouchEvent as ReactTouchEvent,
  Ref,
  RefObject,
} from 'react'
import {
  dataGridCellSelectionCellClasses,
  getDataGridCellSelectionCellAttrs,
  getDataGridHeaderSpans,
  toDataGridDomId,
  useDataGrid,
  useDataGridAtom,
} from '#/components/reui/data-grid/data-grid'
import type {
  DataGridAutoSizeController,
  DataGridFeatures,
  DataGridLayoutProps,
  DataGridTableInstance,
} from '#/components/reui/data-grid/data-grid'
import { flexRender, Subscribe } from '@tanstack/react-table'
import type { Cell, Column, Header, Row } from '@tanstack/react-table'
import { cn } from '#/lib/utils'

import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Spinner } from '#/components/ui/spinner'
import { Icon } from '#/components/icons'

const headerCellSpacingVariants = ({ size }: { size?: 'dense' | 'default' }) =>
  size === 'dense' ? 'px-2 h-8' : 'px-3'

const bodyCellSpacingVariants = ({ size }: { size?: 'dense' | 'default' }) =>
  size === 'dense' ? 'px-2 py-1.5' : 'px-3 py-2'

const bodyCellTruncateWrapVariants = ({
  size,
}: {
  size?: 'dense' | 'default'
}) =>
  size === 'dense'
    ? '-mx-2 -my-1.5 truncate px-2 py-1.5'
    : '-mx-3 -my-2 truncate px-3 py-2'

const footerCellSpacingVariants = ({ size }: { size?: 'dense' | 'default' }) =>
  size === 'dense' ? 'px-2 py-1.5' : 'px-3 py-2'

type DataGridTableState<TData extends object> = Partial<
  DataGridTableInstance<TData>['state']
>

function readDataGridTableState<TData extends object>(
  table: DataGridTableInstance<TData>,
): DataGridTableState<TData> {
  return table.state
}

function readDataGridTableAtoms<TData extends object>(
  table: DataGridTableInstance<TData>,
): Partial<DataGridTableInstance<TData>['atoms']> {
  return table.atoms
}

function getPinningStyles<TData extends object>(
  column: Column<DataGridFeatures, TData, unknown>,
): CSSProperties {
  const isPinned = column.getIsPinned()

  return {
    insetInlineStart:
      isPinned === 'start' ? `${column.getStart('start')}px` : undefined,
    insetInlineEnd:
      isPinned === 'end' ? `${column.getAfter('end')}px` : undefined,
    position: isPinned ? 'sticky' : undefined,
    transform: isPinned ? 'translateZ(0)' : undefined,
    contain: isPinned ? 'paint' : undefined,

    width: column.columnDef.meta?.grow ? undefined : column.getSize(),
    zIndex: isPinned ? 30 : undefined,
    backgroundClip: isPinned ? 'padding-box' : undefined,
  }
}

function getDataGridTreeIndentStyle<TData extends object>(
  row: Row<DataGridFeatures, TData>,
  indent: number = 20,
): CSSProperties {
  // SAFETY: React's CSSProperties omits custom properties by design (its index

  return {
    '--data-grid-tree-padding': `${row.depth * indent}px`,
  } as CSSProperties
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return

  if ('current' in ref) {
    ref.current = value

    return
  }

  ref(value)
}

function getDataGridScrollAreaViewport(node: HTMLElement): HTMLElement | null {
  const scrollViewport = node.closest<HTMLElement>(
    '[data-slot="scroll-area-viewport"]',
  )

  if (!scrollViewport) return null

  const gridContainer = node.closest('[data-slot="data-grid"]')

  if (gridContainer && !gridContainer.contains(scrollViewport)) return null

  return scrollViewport
}

function getDataGridTableFillMeasurementTarget(node: HTMLElement): HTMLElement {
  return getDataGridScrollAreaViewport(node) ?? node.parentElement ?? node
}

function isDataGridPortalEvent(event: {
  currentTarget: Element
  target: EventTarget | null
}) {
  // SAFETY: `contains` only runs once the target answers with a `nodeType`,

  const target = event.target as Node | null

  return !(
    target?.nodeType !== undefined && event.currentTarget.contains(target)
  )
}

type DataGridResizeStartEvent =
  ReactMouseEvent<HTMLElement> | ReactTouchEvent<HTMLElement>

type DataGridResizeDocumentEvent = globalThis.MouseEvent | globalThis.TouchEvent

function isDataGridTouchEvent(
  event: DataGridResizeStartEvent | DataGridResizeDocumentEvent,
): event is ReactTouchEvent<HTMLElement> | globalThis.TouchEvent {
  return 'touches' in event
}

type DataGridTouchListLike = {
  length: number
  item: (index: number) => { identifier: number; clientX: number } | null
}

function findTouchClientX(list: DataGridTouchListLike, identifier: number) {
  for (let i = 0; i < list.length; i++) {
    const touch = list.item(i)

    if (touch && touch.identifier === identifier) return touch.clientX
  }

  return undefined
}

function getDataGridResizeEventClientX(
  event: DataGridResizeStartEvent | DataGridResizeDocumentEvent,
  touchIdentifier?: number,
) {
  if (isDataGridTouchEvent(event)) {
    if (touchIdentifier !== undefined) {
      return (
        findTouchClientX(event.touches, touchIdentifier) ??
        findTouchClientX(event.changedTouches, touchIdentifier)
      )
    }

    const firstTouch = event.touches.length
      ? event.touches[0]
      : event.changedTouches.length
        ? event.changedTouches[0]
        : undefined

    return firstTouch?.clientX
  }

  return event.clientX
}

function startDataGridColumnResizeOnEnd<TData extends object>(
  event: DataGridResizeStartEvent,
  header: Header<DataGridFeatures, TData, unknown>,
  table: DataGridTableInstance<TData>,

  live = false,

  autoSize?: DataGridAutoSizeController,
): (() => void) | undefined {
  const column = table.getColumn(header.column.id)

  if (!column || !column.getCanResize()) return
  const isTouchSession = isDataGridTouchEvent(event)

  if (isTouchSession && event.touches.length > 1) return

  event.persist()

  const ownerDocument = event.currentTarget.ownerDocument
  const ownerWindow = ownerDocument.defaultView
  const previousBodyCursor = ownerDocument.body.style.cursor
  const previousDocumentCursor = ownerDocument.documentElement.style.cursor
  const startSize = header.getSize()

  const touchIdentifier = isTouchSession
    ? event.touches[0]?.identifier
    : undefined

  const dragStartClientX = getDataGridResizeEventClientX(event, touchIdentifier)
  const headerCell = event.currentTarget.closest('th')
  const headerRect = headerCell?.getBoundingClientRect()
  const liveTableElement = live ? headerCell?.closest('table') : null

  const liveViewportElement =
    liveTableElement?.closest<HTMLElement>(
      '[data-slot="data-grid-table-viewport"]',
    ) ?? null

  const liveViewportWidthIsComputed =
    !!liveViewportElement?.style.width.startsWith('calc(')

  const liveContainerWidth = liveViewportElement
    ? getDataGridTableFillMeasurementTarget(liveViewportElement).clientWidth
    : 0

  const totalSizeStart = table.getTotalSize()

  const fillColumnId = table
    .getVisibleLeafColumns()
    .find((visibleColumn) => visibleColumn.columnDef.meta?.fillWidth)?.id

  const leafColumns = getDataGridHeaderLeafColumns(header)

  const resizeRtl =
    (table.options.columnResizeDirection === 'rtl') !==
    (leafColumns[0]?.getIsPinned() === 'end')

  const startOffset =
    headerRect &&
    Number.isFinite(resizeRtl ? headerRect.left : headerRect.right)
      ? resizeRtl
        ? headerRect.left
        : headerRect.right
      : dragStartClientX

  if (dragStartClientX === undefined || startOffset === undefined) {
    return
  }

  ownerDocument.body.style.cursor = 'col-resize'
  ownerDocument.documentElement.style.cursor = 'col-resize'

  const columnSizingStart = leafColumns.map((leafColumn): [string, number] => [
    leafColumn.id,
    leafColumn.getSize(),
  ])

  const liveSpanningHeaders = liveTableElement
    ? getDataGridTableAllFlatHeaders(table)
        .filter((flatHeader) => flatHeader.subHeaders.length > 0)
        .map((flatHeader) => ({
          id: flatHeader.id,
          leaves: getDataGridHeaderLeafColumns(flatHeader).map(
            (leafColumn): [string, number] => [
              leafColumn.id,
              leafColumn.getSize(),
            ],
          ),
        }))
    : []

  const directionMultiplier = resizeRtl ? -1 : 1

  let minDeltaPercentage = -0.999999
  let maxDeltaPercentage = Number.POSITIVE_INFINITY
  columnSizingStart.forEach(([columnId, headerSize]) => {
    if (headerSize <= 0) return

    const leafColumn = table.getColumn(columnId)
    const minSize = leafColumn?.columnDef.minSize
    const maxSize = leafColumn?.columnDef.maxSize

    if (minSize !== undefined) {
      minDeltaPercentage = Math.max(
        minDeltaPercentage,
        minSize / headerSize - 1,
      )
    }

    if (maxSize !== undefined && Number.isFinite(maxSize)) {
      maxDeltaPercentage = Math.min(
        maxDeltaPercentage,
        maxSize / headerSize - 1,
      )
    }
  })

  let lastClientX = dragStartClientX
  let ended = false

  let autoSizePreview: { columnId: string; size: number } | null = null
  const stopListeners: Array<() => void> = []

  const updateOffset = (clientXPos?: number, commit = false) => {
    if (clientXPos === undefined) return

    lastClientX = clientXPos

    const nextColumnSizing: Record<string, number> = {}

    const deltaPercentage = Math.min(
      Math.max(
        ((clientXPos - dragStartClientX) * directionMultiplier) / startSize,
        minDeltaPercentage,
      ),
      maxDeltaPercentage,
    )

    const deltaOffset = deltaPercentage * startSize

    columnSizingStart.forEach(([columnId, headerSize]) => {
      nextColumnSizing[columnId] =
        Math.round(
          Math.max(headerSize + headerSize * deltaPercentage, 0) * 100,
        ) / 100
    })

    if (liveTableElement) {
      let totalSize = totalSizeStart
      columnSizingStart.forEach(([columnId, headerSize]) => {
        const nextSize = nextColumnSizing[columnId]

        totalSize += nextSize - headerSize
        liveTableElement.style.setProperty(
          `--col-${columnId}-size`,
          columnId === fillColumnId
            ? `calc(${nextSize} + var(--data-grid-fill, 0))`
            : String(nextSize),
        )
        liveTableElement.style.setProperty(
          `--header-${columnId}-size`,
          String(nextSize),
        )
      })

      const preview = autoSize?.preview(liveContainerWidth - totalSize)
      autoSizePreview =
        preview && !(preview.columnId in nextColumnSizing) ? preview : null

      if (autoSizePreview && preview) {
        totalSize += preview.size - preview.current
        liveTableElement.style.setProperty(
          `--col-${preview.columnId}-size`,
          preview.columnId === fillColumnId
            ? `calc(${preview.size} + var(--data-grid-fill, 0))`
            : String(preview.size),
        )
        liveTableElement.style.setProperty(
          `--header-${preview.columnId}-size`,
          String(preview.size),
        )
      }

      for (const spanningHeader of liveSpanningHeaders) {
        let size = 0

        for (const [columnId, initialSize] of spanningHeader.leaves) {
          size +=
            nextColumnSizing[columnId] ??
            (autoSizePreview?.columnId === columnId
              ? autoSizePreview.size
              : initialSize)
        }

        liveTableElement.style.setProperty(
          `--header-${spanningHeader.id}-size`,
          String(size),
        )
      }

      const width = `calc(${totalSize}px + var(--data-grid-fill-size, 0px))`
      liveTableElement.style.width = width

      if (liveViewportElement) {
        if (liveViewportWidthIsComputed) {
          liveViewportElement.style.width = width
        }

        const fill = Math.max(0, liveContainerWidth - totalSize)
        liveViewportElement.style.setProperty(
          '--data-grid-fill-size',
          `${fill}px`,
        )
        liveViewportElement.style.setProperty('--data-grid-fill', String(fill))
      }
    } else {
      table.setColumnResizing((old) => ({
        ...old,
        startOffset,
        startSize,
        deltaOffset,
        deltaPercentage,
        columnSizingStart,
        isResizingColumn: column.id,
      }))
    }

    if (commit) {
      if (autoSizePreview) {
        nextColumnSizing[autoSizePreview.columnId] = autoSizePreview.size
        autoSize?.adopt(autoSizePreview.columnId, autoSizePreview.size)
      }

      table.setColumnSizing((old) => ({
        ...old,
        ...nextColumnSizing,
      }))
    }
  }

  const endResize = (clientXPos?: number) => {
    if (ended) return
    ended = true

    stopListeners.forEach((stop) => stop())
    updateOffset(clientXPos, true)
    table.setColumnResizing((old) => ({
      ...old,
      isResizingColumn: false,
      startOffset: null,
      startSize: null,
      deltaOffset: null,
      deltaPercentage: null,
      columnSizingStart: [],
    }))
    ownerDocument.body.style.cursor = previousBodyCursor
    ownerDocument.documentElement.style.cursor = previousDocumentCursor
  }

  const mouseMoveHandler = (moveEvent: globalThis.MouseEvent) => {
    updateOffset(moveEvent.clientX)
  }

  const mouseUpHandler = (upEvent: globalThis.MouseEvent) => {
    endResize(upEvent.clientX)
  }

  const touchMoveHandler = (moveEvent: globalThis.TouchEvent) => {
    if (moveEvent.cancelable) {
      moveEvent.preventDefault()
      moveEvent.stopPropagation()
    }

    updateOffset(getDataGridResizeEventClientX(moveEvent, touchIdentifier))
  }

  const touchEndHandler = (endEvent: globalThis.TouchEvent) => {
    const clientXPos =
      touchIdentifier !== undefined
        ? findTouchClientX(endEvent.changedTouches, touchIdentifier)
        : getDataGridResizeEventClientX(endEvent)

    if (clientXPos === undefined) return

    if (endEvent.cancelable) {
      endEvent.preventDefault()
      endEvent.stopPropagation()
    }

    endResize(clientXPos)
  }

  const touchCancelHandler = () => {
    endResize(lastClientX)
  }

  const windowBlurHandler = () => {
    endResize(lastClientX)
  }

  const passiveIfSupported = { passive: false } as const

  if (isTouchSession) {
    ownerDocument.addEventListener(
      'touchmove',
      touchMoveHandler,
      passiveIfSupported,
    )
    ownerDocument.addEventListener(
      'touchend',
      touchEndHandler,
      passiveIfSupported,
    )
    ownerDocument.addEventListener('touchcancel', touchCancelHandler)
    stopListeners.push(() => {
      ownerDocument.removeEventListener('touchmove', touchMoveHandler)
      ownerDocument.removeEventListener('touchend', touchEndHandler)
      ownerDocument.removeEventListener('touchcancel', touchCancelHandler)
    })
  } else {
    ownerDocument.addEventListener(
      'mousemove',
      mouseMoveHandler,
      passiveIfSupported,
    )
    ownerDocument.addEventListener(
      'mouseup',
      mouseUpHandler,
      passiveIfSupported,
    )
    stopListeners.push(() => {
      ownerDocument.removeEventListener('mousemove', mouseMoveHandler)
      ownerDocument.removeEventListener('mouseup', mouseUpHandler)
    })
  }

  if (ownerWindow) {
    ownerWindow.addEventListener('blur', windowBlurHandler)
    stopListeners.push(() =>
      ownerWindow.removeEventListener('blur', windowBlurHandler),
    )
  }

  table.setColumnResizing((old) => ({
    ...old,
    startOffset,
    startSize,
    deltaOffset: 0,
    deltaPercentage: 0,
    columnSizingStart,
    isResizingColumn: column.id,
  }))

  return () => endResize(lastClientX)
}

type DataGridTablePinnedBoundary = 'top' | 'bottom'

type DataGridTableRowSections<TData extends object> = {
  topRows: Row<DataGridFeatures, TData>[]
  centerRows: Row<DataGridFeatures, TData>[]
  bottomRows: Row<DataGridFeatures, TData>[]
}

function getDataGridTableRowSections<TData extends object>(
  table: DataGridTableInstance<TData>,
  rowsPinnable?: boolean,
): DataGridTableRowSections<TData> {
  if (!rowsPinnable) {
    return {
      topRows: [],
      centerRows: table.getRowModel().rows,
      bottomRows: [],
    }
  }

  return {
    topRows: table.getTopRows(),
    centerRows: table.getCenterRows(),
    bottomRows: table.getBottomRows(),
  }
}

function getDataGridTableResolvedRows<TData extends object>(
  table: DataGridTableInstance<TData>,
  rowsPinnable?: boolean,
) {
  const { topRows, centerRows, bottomRows } = getDataGridTableRowSections(
    table,
    rowsPinnable,
  )

  const resolvedRows: Array<{
    row: Row<DataGridFeatures, TData>
    pinnedBoundary?: DataGridTablePinnedBoundary
  }> = []

  topRows.forEach((row, index) => {
    resolvedRows.push({
      row,
      pinnedBoundary:
        index === topRows.length - 1 &&
        (centerRows.length > 0 || bottomRows.length > 0)
          ? 'top'
          : undefined,
    })
  })

  centerRows.forEach((row) => {
    resolvedRows.push({ row })
  })

  bottomRows.forEach((row, index) => {
    resolvedRows.push({
      row,
      pinnedBoundary:
        index === 0 && (centerRows.length > 0 || topRows.length > 0)
          ? 'bottom'
          : undefined,
    })
  })

  return resolvedRows
}

function getDataGridTableOrderedVisibleColumns<TData extends object>(
  table: DataGridTableInstance<TData>,
): Column<DataGridFeatures, TData, unknown>[] {
  return [
    ...table.getStartVisibleLeafColumns(),
    ...table.getCenterVisibleLeafColumns(),
    ...table.getEndVisibleLeafColumns(),
  ]
}

function getDataGridTableColumnEdges<TData extends object>(
  table: DataGridTableInstance<TData>,
  columnId: string,
) {
  const start = table.getStartVisibleLeafColumns()
  const center = table.getCenterVisibleLeafColumns()
  const end = table.getEndVisibleLeafColumns()

  const first = start.at(0) ?? center.at(0) ?? end.at(0)

  const last = end.at(-1) ?? center.at(-1) ?? start.at(-1)

  return { isFirst: first?.id === columnId, isLast: last?.id === columnId }
}

function getDataGridTableOrderedVisibleCells<TData extends object>(
  row: Row<DataGridFeatures, TData>,
): Cell<DataGridFeatures, TData, unknown>[] {
  return [
    ...row.getStartVisibleCells(),
    ...row.getCenterVisibleCells(),
    ...row.getEndVisibleCells(),
  ]
}

function getDataGridTableMergedHeaderGroups<TData extends object>(
  table: DataGridTableInstance<TData>,
) {
  const leftHeaderGroups = table.getStartHeaderGroups()
  const centerHeaderGroups = table.getCenterHeaderGroups()
  const rightHeaderGroups = table.getEndHeaderGroups()

  const headerGroupCount = Math.max(
    leftHeaderGroups.length,
    centerHeaderGroups.length,
    rightHeaderGroups.length,
  )

  const spans = getDataGridHeaderSpans(table)

  const coveredHeaders = new Map<
    string,
    Header<DataGridFeatures, TData, unknown>[]
  >()

  const getRenderedHeaders = (
    headers: Header<DataGridFeatures, TData>[] = [],
  ) => {
    const rendered = headers.filter((header) => header.rowSpan !== 0)

    if (!spans.size) return rendered

    const cells: Header<DataGridFeatures, TData, unknown>[] = []

    for (let index = 0; index < rendered.length; index++) {
      const header = rendered[index]
      cells.push(header)

      const coveredColumns = header.column.columns.length
        ? undefined
        : spans.get(header.column.id)

      if (!coveredColumns) continue

      const covered: Header<DataGridFeatures, TData, unknown>[] = []

      for (const coveredColumn of coveredColumns) {
        const next = rendered.at(index + 1 + covered.length)

        if (
          next?.column.id !== coveredColumn.id ||
          next.rowSpan !== header.rowSpan
        ) {
          break
        }

        covered.push(next)
      }

      if (!covered.length) continue

      coveredHeaders.set(header.id, covered)
      index += covered.length
    }

    return cells
  }

  return Array.from({ length: headerGroupCount }, (_, index) => {
    const leftGroup = leftHeaderGroups.at(index)
    const centerGroup = centerHeaderGroups.at(index)
    const rightGroup = rightHeaderGroups.at(index)

    return {
      id:
        [leftGroup?.id, centerGroup?.id, rightGroup?.id]
          .filter(Boolean)
          .join(':') || `header-group-${index}`,
      headers: [
        ...(leftGroup?.headers ?? []),
        ...(centerGroup?.headers ?? []),
        ...(rightGroup?.headers ?? []),
      ],

      startHeaders: getRenderedHeaders(leftGroup?.headers),
      centerHeaders: getRenderedHeaders(centerGroup?.headers),
      endHeaders: getRenderedHeaders(rightGroup?.headers),
      coveredHeaders,
    }
  })
}

function getDataGridTableAllFlatHeaders<TData extends object>(
  table: DataGridTableInstance<TData>,
): Header<DataGridFeatures, TData, unknown>[] {
  return [
    ...table.getFlatHeaders(),
    ...table.getStartFlatHeaders(),
    ...table.getCenterFlatHeaders(),
    ...table.getEndFlatHeaders(),
  ]
}

function getDataGridHeaderLeafColumns<TData extends object>(
  header: Header<DataGridFeatures, TData, unknown>,
) {
  if (!header.subHeaders.length) return [header.column]

  const leafColumns = header
    .getLeafHeaders()
    .filter((leafHeader) => !leafHeader.subHeaders.length)
    .map((leafHeader) => leafHeader.column)

  return leafColumns.length ? leafColumns : [header.column]
}

function renderDataGridTableHeadCellContent<TData extends object>(
  header: Header<DataGridFeatures, TData, unknown>,
) {
  return header.isPlaceholder && header.rowSpan <= 1
    ? null
    : flexRender(header.column.columnDef.header, header.getContext())
}

function getDataGridHeadCellResizeHeader<TData extends object>(
  header: Header<DataGridFeatures, TData, unknown>,
  coveredHeaders?: Header<DataGridFeatures, TData, unknown>[],
) {
  return coveredHeaders?.length && header.column.getIsPinned() !== 'end'
    ? coveredHeaders[coveredHeaders.length - 1]
    : header
}

function getDataGridHeadCellSizeVar<TData extends object>(
  header: Header<DataGridFeatures, TData, unknown>,
  coveredHeaders: Header<DataGridFeatures, TData, unknown>[] = [],
) {
  if (!coveredHeaders.length)
    return `calc(var(--header-${header.id}-size) * 1px)`

  const sizes = [header, ...coveredHeaders].map(
    (spanned) => `var(--header-${spanned.id}-size)`,
  )

  return `calc((${sizes.join(' + ')}) * 1px)`
}

function getDataGridHeaderLineEdge<TData extends object>(
  table: DataGridTableInstance<TData>,
  tableLayout: DataGridLayoutProps<TData>['tableLayout'],
  column: Column<DataGridFeatures, TData, unknown>,
): 'start' | 'end' | null {
  if (!tableLayout?.columnsResizable || !column.getCanResize()) return null

  const isPinned = column.getIsPinned()

  if (isPinned === 'end') return tableLayout.columnsPinnable ? null : 'start'

  if (getDataGridTableColumnEdges(table, column.id).isLast) return null

  if (isPinned) return tableLayout.columnsPinnable ? null : 'end'

  if (tableLayout.cellBorder) return null

  if (
    tableLayout.columnsPinnable &&
    column.getIsLastColumn('center') &&
    hasDataGridTableRightPinnedColumns(table)
  ) {
    return null
  }

  return 'end'
}

function hasDataGridTableRightPinnedColumns<TData extends object>(
  table: DataGridTableInstance<TData>,
) {
  return (readDataGridTableState(table).columnPinning?.end.length ?? 0) > 0
}

function hasDataGridFillColumn<TData extends object>(
  table: DataGridTableInstance<TData>,
) {
  return table
    .getVisibleLeafColumns()
    .some((column) => column.columnDef.meta?.fillWidth)
}

function DataGridTableFillCol() {
  const { props, table } = useDataGrid()

  if (!props.tableLayout?.columnsResizable) return null

  return (
    <col
      data-slot="data-grid-table-fill-col"
      style={{
        width: hasDataGridFillColumn(table)
          ? 0
          : 'var(--data-grid-fill-size, 0px)',
      }}
    />
  )
}

function responsiveHidden(className: string | undefined): string | undefined {
  const tokens = className
    ?.split(/\s+/)
    .filter((token) => token === 'hidden' || token.endsWith(':hidden'))

  return tokens?.length ? tokens.join(' ') : undefined
}

function DataGridTableFillHeadCell({
  rowSpan,
}: {
  rowSpan?: number
} = {}) {
  const { props, table } = useDataGrid()

  if (!props.tableLayout?.columnsResizable) return null

  return (
    <th
      aria-hidden="true"
      data-slot="data-grid-table-fill-head-cell"
      rowSpan={rowSpan && rowSpan > 1 ? rowSpan : undefined}
      style={{
        width: hasDataGridFillColumn(table)
          ? 0
          : 'var(--data-grid-fill-size, 0px)',
      }}
      className={cn(
        'p-0',
        props.tableLayout.headerBackground && 'bg-surface-muted',
      )}
    />
  )
}

function DataGridTableFillBodyCell() {
  const { props, table } = useDataGrid()

  if (!props.tableLayout?.columnsResizable) return null

  return (
    <td
      aria-hidden="true"
      data-slot="data-grid-table-fill-body-cell"
      style={{
        width: hasDataGridFillColumn(table)
          ? 0
          : 'var(--data-grid-fill-size, 0px)',
      }}
      className="p-0"
    />
  )
}

function DataGridTableFillFootCell() {
  const { props, table } = useDataGrid()

  if (!props.tableLayout?.columnsResizable) return null

  return (
    <td
      aria-hidden="true"
      data-slot="data-grid-table-fill-foot-cell"
      style={{
        width: hasDataGridFillColumn(table)
          ? 0
          : 'var(--data-grid-fill-size, 0px)',
      }}
      className="p-0"
    />
  )
}

function DataGridTableAddRow() {
  const context = useDataGrid()
  const { i18n, props, table } = context

  if (!props.onRowCreate) return null

  return (
    <tr
      data-slot="data-grid-table-add-row"
      className={cn(
        'hover:bg-row-hover [thead+tbody_&:first-child]:border-t',
        props.tableClassNames?.rowCreate,
      )}
    >
      <td
        colSpan={
          table.getVisibleLeafColumns().length +
          (props.tableLayout?.columnsResizable ? 1 : 0)
        }
        className="p-0"
      >
        <Button
          type="button"
          variant="quiet"
          size="sm"

          className={cn(
            'text-fg-muted flex w-full items-center justify-start rounded-none px-3',
            props.tableLayout?.dense ? 'h-8 px-2' : 'h-9',
          )}
          onClick={(event) => {
            const button = event.currentTarget
            const grid = button.closest('table')

            context.props.onRowCreate?.()
            setTimeout(() => {
              if (
                !button.isConnected &&
                grid?.isConnected &&
                grid.tabIndex >= 0 &&
                (document.activeElement === document.body ||
                  !document.activeElement)
              ) {
                grid.focus()
              }
            }, 0)
          }}
        >
          <Icon name="plus" className="size-4" aria-hidden="true" />
          {props.rowCreateLabel ?? i18n.labels.rowCreate}
        </Button>
      </td>
    </tr>
  )
}

function DataGridTableBase({ children }: { children: ReactNode }) {
  const { props, table, recordCount, i18n } = useDataGrid()
  const columnSizing = useDataGridAtom(table.atoms.columnSizing)
  const leftVisibleColumns = table.getStartVisibleLeafColumns()
  const centerVisibleColumns = table.getCenterVisibleLeafColumns()
  const rightVisibleColumns = table.getEndVisibleLeafColumns()
  const hasRightPinnedColumns = hasDataGridTableRightPinnedColumns(table)

  const columnSizeVars = useMemo(() => {
    if (!props.tableLayout?.columnsResizable) return undefined

    const headers = getDataGridTableAllFlatHeaders(table)

    const fillColumnId = table
      .getVisibleLeafColumns()
      .find((column) => column.columnDef.meta?.fillWidth)?.id

    const colSizes: Record<string, number | string> = {}

    for (const header of headers) {
      colSizes[`--header-${header.id}-size`] = header.getSize()
      colSizes[`--col-${header.column.id}-size`] =
        header.column.id === fillColumnId
          ? `calc(${header.column.getSize()} + var(--data-grid-fill, 0))`
          : header.column.getSize()
    }

    return colSizes
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- the list holds the inputs that move a size variable; `table` itself changes on every state write and would rebuild every variable on each one.
  }, [
    props.tableLayout?.columnsResizable,
    columnSizing,

    table.state.columnVisibility,
    table.state.columnOrder,
    table.state.columnPinning,

    table.options.columns,
  ])

  const cellSelectionOn =
    !!props.tableLayout?.cellSelection &&
    readDataGridTableAtoms(table).cellSelection != null

  return (
    <table
      data-slot="data-grid-table"
      aria-label={i18n.labels.tableLabel}
      role={cellSelectionOn ? 'grid' : undefined}
      aria-multiselectable={
        cellSelectionOn && props.tableLayout?.cellSelectionMode !== 'single'
          ? true
          : undefined
      }

      aria-rowcount={
        cellSelectionOn
          ? Math.max(recordCount, table.getRowsInDisplayOrder().length) + 1
          : undefined
      }
      className={cn(
        'text-fg caption-bottom text-left align-middle text-body font-normal rtl:text-right',

        'in-data-[slot=card]:[--data-grid-card-surface:var(--card)]',

        'rtl:[--data-grid-dir:-1]',
        props.tableLayout?.columnsResizable ? 'min-w-0' : 'w-full min-w-full',
        props.tableLayout?.width === 'auto' ? 'table-auto' : 'table-fixed',
        !props.tableLayout?.columnsResizable && '',
        !props.tableLayout?.columnsDraggable &&
          'border-separate border-spacing-0',
        props.tableClassNames?.base,
      )}
      style={
        props.tableLayout?.columnsResizable
          ? {
              ...columnSizeVars,
              width: `calc(${table.getTotalSize()}px + var(--data-grid-fill-size, 0px))`,
            }
          : props.tableLayout?.width === 'fixed' &&
              table
                .getVisibleLeafColumns()
                .some((column) => column.columnDef.meta?.grow)
            ? { minWidth: table.getTotalSize() }
            : undefined
      }
    >
      <colgroup>
        {[...leftVisibleColumns, ...centerVisibleColumns].map((column) => (
          <col
            key={column.id}
            className={responsiveHidden(column.columnDef.meta?.headerClassName)}
            style={
              props.tableLayout?.columnsResizable
                ? { width: `calc(var(--col-${column.id}-size) * 1px)` }
                : props.tableLayout?.width === 'fixed' &&
                    !column.columnDef.meta?.grow
                  ? { width: column.getSize() }
                  : undefined
            }
          />
        ))}
        {hasRightPinnedColumns ? <DataGridTableFillCol /> : null}
        {rightVisibleColumns.map((column) => (
          <col
            key={column.id}
            className={responsiveHidden(column.columnDef.meta?.headerClassName)}
            style={
              props.tableLayout?.columnsResizable
                ? { width: `calc(var(--col-${column.id}-size) * 1px)` }
                : props.tableLayout?.width === 'fixed' &&
                    !column.columnDef.meta?.grow
                  ? { width: column.getSize() }
                  : undefined
            }
          />
        ))}
        {!hasRightPinnedColumns ? <DataGridTableFillCol /> : null}
      </colgroup>
      {children}
    </table>
  )
}

function DataGridTableViewport({
  children,
  className,
  viewportRef,
  style,
}: {
  children: ReactNode
  className?: string
  viewportRef?: Ref<HTMLDivElement>
  style?: CSSProperties
}) {
  const { props, table, autoSize } = useDataGrid()

  useDataGridAtom(table.atoms.columnSizing)
  const isColumnsResizable = !!props.tableLayout?.columnsResizable
  const viewportNodeRef = useRef<HTMLDivElement | null>(null)
  const fillStateRef = useRef({ containerWidth: 0, appliedFill: -1 })
  const stopContainerObserverRef = useRef<(() => void) | null>(null)

  const latestRef = useRef({ table, autoSize })
  useLayoutEffect(() => {
    latestRef.current = { table, autoSize }
  })

  const syncFillWidth = useCallback(() => {
    const node = viewportNodeRef.current

    if (!node) return

    const latest = latestRef.current

    const freeSpace =
      fillStateRef.current.containerWidth - latest.table.getTotalSize()

    const fillWidth = Math.max(0, freeSpace)

    if (fillStateRef.current.appliedFill !== fillWidth) {
      fillStateRef.current.appliedFill = fillWidth
      node.style.setProperty('--data-grid-fill-size', `${fillWidth}px`)

      node.style.setProperty('--data-grid-fill', String(fillWidth))
    }

    latest.autoSize?.apply(freeSpace)
  }, [])

  const handleViewportRef = useCallback(
    (node: HTMLDivElement | null) => {
      stopContainerObserverRef.current?.()
      stopContainerObserverRef.current = null
      viewportNodeRef.current = node
      assignRef(viewportRef, node)

      if (!node) return

      if (!isColumnsResizable) {
        fillStateRef.current.appliedFill = -1
        node.style.removeProperty('--data-grid-fill-size')
        node.style.removeProperty('--data-grid-fill')

        return
      }

      const measurementTarget = getDataGridTableFillMeasurementTarget(node)

      const measure = () => {
        fillStateRef.current.containerWidth = measurementTarget.clientWidth
        syncFillWidth()
      }

      measure()

      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure)
        observer.observe(measurementTarget)
        stopContainerObserverRef.current = () => observer.disconnect()
      }
    },
    [isColumnsResizable, syncFillWidth, viewportRef],
  )

  useLayoutEffect(() => {
    if (!isColumnsResizable) return
    syncFillWidth()
  })

  return (
    <div
      data-slot="data-grid-table-viewport"
      ref={handleViewportRef}
      className={cn('relative min-w-full align-top', className)}
      style={{
        ...(isColumnsResizable
          ? {
              width: `calc(${table.getTotalSize()}px + var(--data-grid-fill-size, 0px))`,
            }
          : undefined),
        ...style,
      }}
    >
      {children}
      <DataGridTableResizeIndicator viewportNodeRef={viewportNodeRef} />
    </div>
  )
}

function DataGridTableHead({ children }: { children: ReactNode }) {
  const { props } = useDataGrid()

  return (
    <thead
      className={cn(
        props.tableClassNames?.header,
        props.tableLayout?.headerSticky && props.tableClassNames?.headerSticky,
      )}
    >
      {children}
    </thead>
  )
}

function DataGridTableHeadRow({
  children,
}: {
  children: ReactNode
  rowId: string
}) {
  const { props, table } = useDataGrid()
  const isMultiLevel = table.getHeaderGroups().length > 1

  return (
    <tr
      aria-rowindex={props.tableLayout?.cellSelection ? 1 : undefined}
      className={cn(
        props.tableLayout?.headerBorder && '[&>th]:border-b',

        props.tableLayout?.cellBorder && !isMultiLevel && '*:last:border-e-0',
        props.tableLayout?.stripped && 'bg-transparent',
        props.tableLayout?.headerBackground === false && 'bg-transparent',
        props.tableClassNames?.headerRow,
      )}
    >
      {children}
    </tr>
  )
}

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- one head cell resolves its pinning family, its span, its merged run, its band and its resize seam together; splitting those would spread one th's geometry across files.
function DataGridTableHeadRowCell<TData extends object>({
  children,
  header,
  coveredHeaders = [],
  dndRef,
  dndStyle,
}: {
  children: ReactNode
  header: Header<DataGridFeatures, TData, unknown>

  coveredHeaders?: Header<DataGridFeatures, TData, unknown>[]
  dndRef?: React.Ref<HTMLTableCellElement>
  dndStyle?: CSSProperties
}) {
  const { props, table } = useDataGrid<TData>()

  useDataGridAtom(table.atoms.columnSizing)

  const { column } = header

  const isGroup = column.columns.length > 0

  const isSpan = coveredHeaders.length > 0

  const leafColumns = isSpan
    ? [column, ...coveredHeaders.map((covered) => covered.column)]
    : getDataGridHeaderLeafColumns(header)

  const colSpan = coveredHeaders.reduce(
    (sum, covered) => sum + covered.colSpan,
    header.colSpan,
  )

  const size = coveredHeaders.reduce(
    (sum, covered) => sum + covered.getSize(),
    header.getSize(),
  )

  const resizeColumn = getDataGridHeadCellResizeHeader(
    header,
    coveredHeaders,
  ).column

  const firstLeaf = leafColumns[0] ?? column
  const lastLeaf = leafColumns[leafColumns.length - 1] ?? column
  const isPinned = firstLeaf.getIsPinned()

  const isFirstStartPinned =
    isPinned === 'start' && firstLeaf.getIsFirstColumn('start')

  const isLastStartPinned =
    isPinned === 'start' && lastLeaf.getIsLastColumn('start')

  const isFirstEndPinned =
    isPinned === 'end' && firstLeaf.getIsFirstColumn('end')

  const isLastEndPinned = isPinned === 'end' && lastLeaf.getIsLastColumn('end')

  const edges = {
    isFirst: getDataGridTableColumnEdges(table, firstLeaf.id).isFirst,
    isLast: getDataGridTableColumnEdges(table, lastLeaf.id).isLast,
  }

  const isMultiLevel = table.getHeaderGroups().length > 1

  const isBanded =
    header.rowSpan > 1 || (isMultiLevel && header.subHeaders.length === 0)

  const groupLineEdge =
    isGroup && !column.getCanResize()
      ? getDataGridHeaderLineEdge(table, props.tableLayout, lastLeaf) === 'end'
        ? 'end'
        : getDataGridHeaderLineEdge(table, props.tableLayout, firstLeaf) ===
            'start'
          ? 'start'
          : null
      : null

  const hasColumnDividers =
    !!props.tableLayout?.cellBorder || !!props.tableLayout?.columnsResizable

  const headerCellSpacing = headerCellSpacingVariants({
    size: props.tableLayout?.dense ? 'dense' : 'default',
  })

  const sortDirection = column.getIsSorted()

  return (
    <th
      ref={dndRef}

      scope="col"
      colSpan={colSpan > 1 ? colSpan : undefined}
      rowSpan={header.rowSpan > 1 ? header.rowSpan : undefined}
      aria-sort={
        sortDirection === 'asc'
          ? 'ascending'
          : sortDirection === 'desc'
            ? 'descending'
            : column.getCanSort()
              ? 'none'
              : undefined
      }
      aria-colindex={
        props.tableLayout?.cellSelection ? firstLeaf.getIndex() + 1 : undefined
      }
      data-col-id={column.id}
      data-header-id={header.id}

      data-header-depth={header.headerGroup?.depth}
      data-group={isGroup || undefined}
      data-merged={header.rowSpan > 1 || undefined}
      data-span={isSpan ? colSpan : undefined}
      style={{
        ...(props.tableLayout?.width === 'fixed' &&
          !props.tableLayout.columnsResizable &&
          !column.columnDef.meta?.grow && {
            width: size,
          }),
        ...(props.tableLayout?.columnsPinnable &&
          column.getCanPin() &&
          (isGroup || isSpan
            ? {
                ...getPinningStyles(isPinned === 'end' ? lastLeaf : firstLeaf),
                width: size,
              }
            : getPinningStyles(column))),

        ...(props.tableLayout?.headerSticky && isPinned && { top: 0 }),
        ...(props.tableLayout?.columnsResizable && {
          width: getDataGridHeadCellSizeVar(header, coveredHeaders),
        }),
        ...(dndStyle ? dndStyle : null),
      }}
      data-pinned={isPinned || undefined}
      data-outer-pinned-col={
        isFirstStartPinned ? 'start' : isLastEndPinned ? 'end' : undefined
      }
      data-last-col={
        isLastStartPinned ? 'start' : isFirstEndPinned ? 'end' : undefined
      }
      className={cn(
        'text-fg relative h-10 text-left align-middle font-medium rtl:text-right [&:has([role=checkbox])]:pe-0',
        headerCellSpacing,
        isBanded && 'align-bottom',
        props.tableLayout?.headerBackground && 'bg-surface-muted',
        props.tableLayout?.cellBorder && 'border-e',

        props.tableLayout?.cellBorder &&
          isMultiLevel &&
          edges.isLast &&
          'border-e-0',

        props.tableLayout?.cellBorder &&
          props.tableLayout.columnsResizable &&
          (props.tableLayout.columnsPinnable ||
            !hasDataGridTableRightPinnedColumns(table)) &&
          !isPinned &&
          lastLeaf.getIsLastColumn('center') &&
          'border-e-0',

        isGroup && (hasColumnDividers ? 'border-b' : 'border-b-transparent'),
        props.tableLayout?.columnsResizable &&
          resizeColumn.getCanResize() &&
          (isPinned ? 'overflow-hidden' : 'overflow-visible'),

        props.tableLayout?.columnsResizable &&
          resizeColumn.getCanResize() &&
          edges.isLast &&
          isPinned !== 'end' &&
          'pe-8',
        props.tableLayout?.columnsPinnable &&
          column.getCanPin() &&
          cn(
            'data-pinned:bg-surface-muted data-outer-pinned-col:bg-clip-padding data-pinned:isolate',

            '[&[data-pinned=end][data-last-col=end]]:shadow-[inset_calc(1px*var(--data-grid-dir,1))_0_0_0_var(--border)] [&[data-pinned=start][data-last-col=start]]:shadow-[inset_calc(-1px*var(--data-grid-dir,1))_0_0_0_var(--border)]',
          ),
        header.column.columnDef.meta?.headerClassName,
        edges.isFirst || edges.isLast ? props.tableClassNames?.edgeCell : '',
      )}
    >
      {isBanded ? (
        <div
          data-slot="data-grid-table-head-cell-band"
          className={cn(
            'table w-full table-fixed',
            props.tableLayout?.dense
              ? props.tableLayout.headerBorder
                ? 'h-[calc(--spacing(8)-1px)]'
                : 'h-8'
              : props.tableLayout?.headerBorder
                ? 'h-[calc(--spacing(10)-1px)]'
                : 'h-10',
          )}
        >
          <div className="table-cell align-middle">{children}</div>
        </div>
      ) : (
        children
      )}
      {isGroup && !hasColumnDividers ? (
        <span
          aria-hidden="true"
          data-slot="data-grid-table-head-group-rule"
          className={cn(
            'bg-border pointer-events-none absolute h-px',

            props.tableLayout?.headerBorder ? '-bottom-px' : 'bottom-0',
            props.tableLayout?.dense ? 'inset-x-2' : 'inset-x-3',
          )}
        />
      ) : null}
      {groupLineEdge ? (
        <span
          aria-hidden="true"
          data-slot="data-grid-table-head-divider"
          className={cn(
            'bg-border pointer-events-none absolute inset-y-0 w-px',
            groupLineEdge === 'end' ? 'end-0' : 'start-0',
          )}
        />
      ) : null}
    </th>
  )
}

const DATA_GRID_DEFAULT_COLUMN_RESIZE_MODE = 'onEnd' as const

function getDataGridColumnResizeMode(
  layoutMode: 'onChange' | 'onEnd' | undefined,
  tableMode: 'onChange' | 'onEnd' | undefined,
) {
  return layoutMode ?? tableMode ?? DATA_GRID_DEFAULT_COLUMN_RESIZE_MODE
}

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- the handle's class list is the geometry of every pinning, edge and border case in one place, so a seam cannot drift between them.
function DataGridTableHeadRowCellResize<TData extends object>({
  header,
}: {
  header: Header<DataGridFeatures, TData, unknown>
}) {
  const { props, table, autoSize } = useDataGrid<TData>()

  useDataGridAtom(
    table.atoms.columnResizing,
    (resizing) => resizing?.isResizingColumn,
  )
  const { column } = header

  const leafColumns = getDataGridHeaderLeafColumns(header)
  const isPinned = (leafColumns[0] ?? column).getIsPinned()

  const edgeColumn =
    isPinned === 'end' ? leafColumns[0] : leafColumns[leafColumns.length - 1]

  const isLastVisibleColumn = getDataGridTableColumnEdges(
    table,
    edgeColumn.id,
  ).isLast

  const hidesLastCenterLine =
    props.tableLayout?.columnsPinnable &&
    edgeColumn.getIsLastColumn('center') &&
    hasDataGridTableRightPinnedColumns(table)

  const isResizeModeOnEnd =
    getDataGridColumnResizeMode(
      props.tableLayout?.columnsResizeMode,
      table.options.columnResizeMode,
    ) === 'onEnd'

  const stopResizeSessionRef = useRef<(() => void) | undefined>(undefined)

  useEffect(() => {
    return () => {
      stopResizeSessionRef.current?.()
      stopResizeSessionRef.current = undefined
    }
  }, [])

  const handleMouseDown = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.button !== 0) return

    event.preventDefault()
    event.stopPropagation()

    stopResizeSessionRef.current?.()
    stopResizeSessionRef.current = startDataGridColumnResizeOnEnd(
      event,
      header,
      table,
      !isResizeModeOnEnd,
      autoSize,
    )
  }

  const handleTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()

    stopResizeSessionRef.current?.()
    stopResizeSessionRef.current = startDataGridColumnResizeOnEnd(
      event,
      header,
      table,
      !isResizeModeOnEnd,
      autoSize,
    )
  }

  return (
    <span
      data-slot="data-grid-table-resize-handle"
      {...{
        onDoubleClick: () => column.resetSize(),
        onMouseDown: handleMouseDown,
        onTouchStart: handleTouchStart,
        className: cn(
          'absolute top-0 h-full cursor-col-resize touch-none select-none z-10 flex',
          isPinned === 'end'
            ? cn(
                'start-0 w-5 justify-start',
                props.tableLayout?.columnsPinnable
                  ? 'before:hidden'
                  : 'before:absolute before:inset-y-0 before:start-0 before:w-px before:bg-border',
              )
            : isLastVisibleColumn
              ? 'end-0 w-5 justify-end before:hidden'
              : isPinned
                ? cn(
                    'end-0 w-5 justify-end',

                    props.tableLayout?.columnsPinnable
                      ? 'before:hidden'
                      : 'before:absolute before:inset-y-0 before:end-0 before:w-px before:bg-border',
                  )
                : cn(
                    '-end-2 w-5 justify-center',

                    props.tableLayout?.cellBorder || hidesLastCenterLine
                      ? 'before:hidden'
                      : 'before:absolute before:inset-y-0 before:end-2 before:w-px before:bg-border',
                  ),
          column.getIsResizing() &&
            (isResizeModeOnEnd
              ? 'opacity-100'
              : isLastVisibleColumn && isPinned !== 'end'
                ? 'before:absolute before:end-0 before:block before:inset-y-0 before:w-0.5 before:bg-primary opacity-100'
                : isPinned
                  ? 'before:block before:bg-primary before:w-0.5 opacity-100'
                  : cn(
                      'before:absolute before:inset-y-0 before:block before:w-0.5 before:bg-primary opacity-100',

                      props.tableLayout?.cellBorder && !hidesLastCenterLine
                        ? 'before:end-[calc(--spacing(2)-1px)]'
                        : 'before:end-2',
                    )),
        ),
      }}
    />
  )
}

function DataGridTableResizeIndicator({
  viewportNodeRef,
}: {
  viewportNodeRef: RefObject<HTMLDivElement | null>
}) {
  const { props, table } = useDataGrid()
  const indicatorRef = useRef<HTMLDivElement | null>(null)
  const indicatorHeadRef = useRef<HTMLDivElement | null>(null)

  const headerHeightCacheRef = useRef<{
    key: string | false
    value: number
  }>({ key: false, value: 0 })

  const liveColumnResizing = useDataGridAtom(table.atoms.columnResizing)

  const columnResizing: typeof liveColumnResizing | undefined =
    liveColumnResizing ?? readDataGridTableState(table).columnResizing

  const resizingColumnId = columnResizing?.isResizingColumn

  const resizeStartOffset = columnResizing?.startOffset
  const resizeDeltaOffset = columnResizing?.deltaOffset ?? 0

  const resizeMode = getDataGridColumnResizeMode(
    props.tableLayout?.columnsResizeMode,
    table.options.columnResizeMode,
  )

  const isActive = !!(
    props.tableLayout?.columnsResizable &&
    resizeMode === 'onEnd' &&
    resizingColumnId
  )

  useLayoutEffect(() => {
    const indicator = indicatorRef.current
    const indicatorHead = indicatorHeadRef.current
    const viewportElement = viewportNodeRef.current

    if (!isActive || !indicator || !indicatorHead || !resizingColumnId) return

    const resizingHeader = table
      .getFlatHeaders()
      .find(
        (header) =>
          header.column.id === resizingColumnId ||
          header.id === resizingColumnId,
      )

    if (!resizingHeader) return

    const directionMultiplier =
      (table.options.columnResizeDirection === 'rtl') !==
      (resizingHeader.column.getIsPinned() === 'end')
        ? -1
        : 1

    const deltaOffset = resizeDeltaOffset * directionMultiplier

    const viewportRoot =
      viewportElement ??
      indicator.closest<HTMLElement>('[data-slot="data-grid-table-viewport"]')

    if (
      headerHeightCacheRef.current.key !== resizingColumnId ||
      headerHeightCacheRef.current.value <= 0
    ) {
      headerHeightCacheRef.current = {
        key: resizingColumnId,
        value:
          viewportRoot
            ?.querySelector('[data-slot="data-grid-table"] thead')
            ?.getBoundingClientRect().height ?? 0,
      }
    }

    const headerHeight = headerHeightCacheRef.current.value

    const spanOwnerId = [...getDataGridHeaderSpans(table)].find(([, covered]) =>
      covered.some((leaf) => leaf.id === resizingHeader.column.id),
    )?.[0]

    const headerCellElement = viewportRoot?.querySelector<HTMLElement>(
      `thead th[data-col-id="${CSS.escape(spanOwnerId ?? resizingHeader.column.id)}"]`,
    )

    let indicatorLeft: number

    if (headerCellElement && viewportRoot) {
      const anchorRect = headerCellElement.getBoundingClientRect()

      const edgeClientX =
        (table.options.columnResizeDirection === 'rtl') !==
        (resizingHeader.column.getIsPinned() === 'end')
          ? anchorRect.left
          : anchorRect.right

      indicatorLeft = edgeClientX - viewportRoot.getBoundingClientRect().left
    } else if (resizeStartOffset != null && viewportElement) {
      indicatorLeft =
        resizeStartOffset - viewportElement.getBoundingClientRect().left
    } else {
      indicatorLeft = resizingHeader.getStart() + resizingHeader.getSize()
    }

    indicator.style.left = `${indicatorLeft}px`
    indicator.style.transform = `translateX(${deltaOffset}px)`
    indicatorHead.style.height = `${Math.max(headerHeight, 6)}px`
  })

  if (!isActive) return null

  return (
    <div
      ref={indicatorRef}
      aria-hidden="true"
      data-slot="data-grid-table-resize-indicator"
      className="pointer-events-none absolute inset-y-0 z-50"
    >
      <div className="bg-ring absolute inset-y-0 left-0 w-px -translate-x-1/2" />
      <div
        ref={indicatorHeadRef}
        className="bg-primary rounded-b-sm absolute top-0 left-0 -translate-x-1/2 shadow-xs"
        style={{ width: 5 }}
      />
    </div>
  )
}

function DataGridTableRowSpacer() {
  return (
    <tbody
      aria-hidden="true"
      className="h-2"
      data-slot="data-grid-table-body-spacer"
    ></tbody>
  )
}

function DataGridTableBody({ children }: { children: ReactNode }) {
  const { props } = useDataGrid()

  return (
    <tbody
      data-slot="data-grid-table-body"
      className={cn(
        props.tableLayout?.rowRounded && '[&_td:first-child]:rounded-l-lg',
        props.tableLayout?.rowRounded && '[&_td:last-child]:rounded-r-lg',
        props.tableClassNames?.body,
      )}
    >
      {children}
    </tbody>
  )
}

function DataGridTableFoot({ children }: { children: ReactNode }) {
  const { props } = useDataGrid()

  return (
    <tfoot
      data-slot="data-grid-table-foot"
      className={cn(
        props.tableLayout?.rowBorder && '[&>tr:first-child>td]:border-t',
        props.tableClassNames?.footer,
      )}
    >
      {children}
    </tfoot>
  )
}

function DataGridTableFootRow({ children }: { children: ReactNode }) {
  const { props, table } = useDataGrid()
  const footRowBottomBorderClasses = '[&:not(:last-child)>td]:border-b'

  return (
    <tr
      data-slot="data-grid-table-foot-row"
      className={cn(
        props.tableLayout?.footerBackground && 'bg-surface-muted',
        props.tableLayout?.rowBorder && footRowBottomBorderClasses,
        props.tableLayout?.cellBorder && '*:last:border-e-0',

        props.tableLayout?.cellBorder &&
          props.tableLayout.columnsResizable &&
          (props.tableLayout.columnsPinnable ||
            !hasDataGridTableRightPinnedColumns(table)) &&
          '[&>td:has(+td[data-slot=data-grid-table-fill-foot-cell])]:border-e-0',
      )}
    >
      {children}
      <DataGridTableFillFootCell />
    </tr>
  )
}

function DataGridTableFootRowCell({
  children,
  colSpan,
  className,
}: {
  children?: ReactNode
  colSpan?: number
  className?: string
}) {
  const { props } = useDataGrid()

  const spacing = footerCellSpacingVariants({
    size: props.tableLayout?.dense ? 'dense' : 'default',
  })

  return (
    <td
      colSpan={colSpan}
      className={cn(
        'text-secondary-foreground/80 align-middle font-medium',
        spacing,
        props.tableLayout?.footerBackground && 'bg-surface-muted',
        props.tableLayout?.cellBorder && 'border-e',
        className,
      )}
    >
      {children}
    </td>
  )
}

function DataGridTableBodyRowSkeleton({ children }: { children: ReactNode }) {
  const { props } = useDataGrid()

  return (
    <tr
      className={cn(
        'hover:bg-row-hover data-[state=selected]:bg-selection',
        props.onRowClick && 'cursor-pointer',
        !props.tableLayout?.stripped &&
          props.tableLayout?.rowBorder &&
          'border-border border-b [&:not(:last-child)>td]:border-b',
        props.tableLayout?.cellBorder && '*:last:border-e-0',
        props.tableLayout?.stripped &&
          'odd:bg-surface-muted odd:hover:bg-surface-hover hover:bg-transparent',
        props.tableClassNames?.bodyRow,
      )}
    >
      {children}
    </tr>
  )
}

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a skeleton cell mirrors the body cell's pinning, border and resizing rules; the branches are those rules.
function DataGridTableBodyRowSkeletonCell<TData extends object>({
  children,
  column,
}: {
  children: ReactNode
  column: Column<DataGridFeatures, TData, unknown>
}) {
  const { props, table } = useDataGrid()
  const isPinned = column.getIsPinned()

  const isLastStartPinned =
    isPinned === 'start' && column.getIsLastColumn('start')

  const isFirstEndPinned = isPinned === 'end' && column.getIsFirstColumn('end')
  const edges = getDataGridTableColumnEdges(table, column.id)

  const bodyCellSpacing = bodyCellSpacingVariants({
    size: props.tableLayout?.dense ? 'dense' : 'default',
  })

  return (
    <td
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
        'align-middle',
        bodyCellSpacing,
        props.tableLayout?.cellBorder && 'border-e',
        props.tableLayout?.cellBorder &&
          props.tableLayout.columnsResizable &&
          (props.tableLayout.columnsPinnable ||
            !hasDataGridTableRightPinnedColumns(table)) &&
          !column.getIsPinned() &&
          column.getIsLastColumn('center') &&
          'border-e-0',
        props.tableLayout?.columnsResizable &&
          column.getCanResize() &&
          'truncate',
        column.columnDef.meta?.cellClassName,
        props.tableLayout?.columnsPinnable &&
          column.getCanPin() &&
          'data-pinned:isolate data-pinned:bg-[color:var(--data-grid-surface,var(--data-grid-card-surface,var(--background)))] [&[data-pinned=end][data-last-col=end]]:shadow-[inset_calc(1px*var(--data-grid-dir,1))_0_0_0_var(--border)] [&[data-pinned=start][data-last-col=start]]:shadow-[inset_calc(-1px*var(--data-grid-dir,1))_0_0_0_var(--border)]',
        edges.isFirst || edges.isLast ? props.tableClassNames?.edgeCell : '',
      )}
    >
      {children}
    </td>
  )
}

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- the row owns its selection, status, pinning and virtualised attributes on one element; spreading them would duplicate the row contract.
function DataGridTableBodyRow<TData extends object>({
  children,
  row,
  pinnedBoundary,
  rowRef,
  dndRef,
  dndStyle,
  dndDragging,
  dataIndex,
}: {
  children: ReactNode
  row: Row<DataGridFeatures, TData>
  pinnedBoundary?: DataGridTablePinnedBoundary
  rowRef?: React.Ref<HTMLTableRowElement>
  dndRef?: React.Ref<HTMLTableRowElement>
  dndStyle?: CSSProperties
  dndDragging?: boolean
  dataIndex?: number
}) {
  const context = useDataGrid()
  const { props, table } = context
  const isRowPinned = row.getIsPinned()
  const rowStatus = props.getRowStatus?.(row.original)

  const bodyRowBottomBorderClasses = '[&:not(:last-child)>td]:border-b'

  return (
    // react-doctor-disable-next-line react-doctor/click-events-have-key-events -- the row click is a pointer convenience: the row is not focusable, and the keyboard path is the link each registry renders inside a cell.
    <tr
      ref={(node) => {
        assignRef(rowRef, node)
        assignRef(dndRef, node)
      }}
      style={{ ...(dndStyle ? dndStyle : null) }}
      data-state={
        table.options.enableRowSelection && row.getIsSelected()
          ? 'selected'
          : undefined
      }
      data-index={dataIndex}
      data-row-id={row.id}
      data-depth={row.depth || undefined}
      data-row-pinned={isRowPinned || undefined}
      data-row-pinned-boundary={pinnedBoundary}
      data-row-status={rowStatus}

      data-dragging={dndDragging || undefined}

      aria-rowindex={
        props.tableLayout?.cellSelection ? row.index + 2 : undefined
      }
      onClick={(event) => {
        if (isDataGridPortalEvent(event)) return

        context.props.onRowClick?.(row.original)
      }}
      className={cn(
        'hover:bg-row-hover data-[state=selected]:bg-selection',

        props.tableLayout?.columnsPinnable &&
          'hover:[&>td[data-pinned]]:bg-row-hover data-[state=selected]:[&>td[data-pinned]]:bg-selection',
        props.onRowClick && 'cursor-pointer',

        props.getRowStatus &&
          'data-[row-status=deleted]:bg-danger-wash data-[row-status=deleted]:opacity-60 data-[row-status=dirty]:bg-warning-wash data-[row-status=new]:bg-success-wash data-[row-status=deleted]:[&_td]:line-through',
        props.getRowStatus &&
          props.tableLayout?.columnsPinnable &&
          'data-[row-status=deleted]:[&>td[data-pinned]]:bg-[color-mix(in_oklab,var(--destructive)_5%,var(--data-grid-surface,var(--data-grid-card-surface,var(--background))))] data-[row-status=dirty]:[&>td[data-pinned]]:bg-[color-mix(in_oklab,var(--color-amber-500)_5%,var(--data-grid-surface,var(--data-grid-card-surface,var(--background))))] data-[row-status=new]:[&>td[data-pinned]]:bg-[color-mix(in_oklab,var(--color-green-500)_5%,var(--data-grid-surface,var(--data-grid-card-surface,var(--background))))]',
        rowStatus === 'new' && props.tableClassNames?.rowNew,
        rowStatus === 'dirty' && props.tableClassNames?.rowDirty,
        rowStatus === 'deleted' && props.tableClassNames?.rowDeleted,
        !props.tableLayout?.stripped &&
          props.tableLayout?.rowBorder &&
          bodyRowBottomBorderClasses,
        props.tableLayout?.cellBorder &&
          `*:last:border-e-0 ${bodyRowBottomBorderClasses}`,

        props.tableLayout?.stripped &&
          (dataIndex !== undefined
            ? cn(
                'hover:bg-transparent',
                dataIndex % 2 === 0 &&
                  'bg-surface-muted hover:bg-surface-hover',
              )
            : 'odd:bg-surface-muted odd:hover:bg-surface-hover hover:bg-transparent'),
        props.tableLayout?.rowsPinnable &&
          isRowPinned &&
          'bg-surface-muted hover:bg-surface-hover',
        pinnedBoundary === 'top' &&
          '[&>td]:shadow-[0_2px_0_rgba(0,0,0,0.03)] dark:[&>td]:shadow-[0_2px_0_rgba(255,255,255,0.06)]',

        pinnedBoundary === 'bottom' &&
          '[&>td]:shadow-[0_-2px_0_rgba(0,0,0,0.03)] dark:[&>td]:shadow-[0_-2px_0_rgba(255,255,255,0.06)]',
        props.tableLayout?.rowsPinnable &&
          isRowPinned &&
          props.tableClassNames?.rowPinned,
        props.tableClassNames?.bodyRow,
      )}
    >
      {children}
    </tr>
  )
}

function DataGridTableBodyRowExpandded<TData extends object>({
  row,
}: {
  row: Row<DataGridFeatures, TData>
}) {
  const { props, table } = useDataGrid()

  const expandedContent = table
    .getAllColumns()
    .find((column) => column.columnDef.meta?.expandedContent)?.columnDef
    .meta?.expandedContent

  if (!expandedContent) return null

  const bodyRowBottomBorderClasses = '[&:not(:last-child)>td]:border-b'

  return (
    <tr
      className={cn(props.tableLayout?.rowBorder && bodyRowBottomBorderClasses)}
    >
      <td
        colSpan={
          getDataGridTableOrderedVisibleCells(row).length +
          (props.tableLayout?.columnsResizable ? 1 : 0)
        }
      >
        {expandedContent(row.original)}
      </td>
    </tr>
  )
}

function isDataGridCellInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'button, a, input, select, textarea, [contenteditable], [role="checkbox"], [data-cell-interactive], [data-slot="data-grid-table-row-expand"], [data-slot="data-grid-cell-fill-handle"]',
    ) != null
  )
}

function DataGridTableBodyRowCell<TData extends object>({
  children,
  cell,
  dndRef,
  dndStyle,
  columnIndex,
}: {
  children: ReactNode
  cell: Cell<DataGridFeatures, TData, unknown>
  dndRef?: React.Ref<HTMLTableCellElement>
  dndStyle?: CSSProperties

  columnIndex?: number
}) {
  const { props, table, gridId } = useDataGrid()

  const { column, row } = cell
  const isPinned = column.getIsPinned()

  const isLastStartPinned =
    isPinned === 'start' && column.getIsLastColumn('start')

  const isFirstEndPinned = isPinned === 'end' && column.getIsFirstColumn('end')
  const edges = getDataGridTableColumnEdges(table, column.id)

  const bodyCellSpacing = bodyCellSpacingVariants({
    size: props.tableLayout?.dense ? 'dense' : 'default',
  })

  const cellSelectionOn =
    !!props.tableLayout?.cellSelection &&
    readDataGridTableAtoms(table).cellSelection != null

  const rangeSelectionOn =
    cellSelectionOn && props.tableLayout?.cellSelectionMode !== 'single'

  const renderTd = (
    selection: ReturnType<typeof getDataGridCellSelectionCellAttrs> | null,
  ) => (
    <td
      ref={dndRef}

      id={
        cellSelectionOn
          ? `${gridId}c-${toDataGridDomId(row.id)}-${toDataGridDomId(column.id)}`
          : undefined
      }
      aria-colindex={cellSelectionOn ? column.getIndex() + 1 : undefined}
      style={{
        ...(props.tableLayout?.columnsPinnable &&
          column.getCanPin() &&
          getPinningStyles(column)),

        ...(cellSelectionOn ? { contain: undefined } : null),
        ...(props.tableLayout?.columnsResizable && {
          width: `calc(var(--col-${column.id}-size) * 1px)`,
        }),
        ...(dndStyle ? dndStyle : null),
      }}
      data-pinned={isPinned || undefined}
      data-last-col={
        isLastStartPinned ? 'start' : isFirstEndPinned ? 'end' : undefined
      }
      data-cell-status={props.getCellStatus?.(row.original, column.id)}
      data-column-index={columnIndex}
      {...(selection ? selection : null)}
      onMouseDown={
        selection
          ? (event) => {
              if (event.button !== 0 || isDataGridPortalEvent(event)) return

              if (isDataGridCellInteractiveTarget(event.target)) {
                if (
                  rangeSelectionOn &&
                  ((event.shiftKey && !event.altKey) ||
                    event.metaKey ||
                    event.ctrlKey) &&
                  cell.getCanSelect()
                ) {
                  event.preventDefault()
                  cell.getSelectionStartHandler()(event)

                  return
                }

                if (cell.getCanSelect()) {
                  if (rangeSelectionOn) {
                    cell.getSelectionStartHandler()(event)
                  } else {
                    table.setFocusedCell(row.id, column.id)
                  }
                }

                return
              }

              if (!rangeSelectionOn) {
                if (cell.getCanSelect()) {
                  table.setFocusedCell(row.id, column.id)
                }

                return
              }

              cell.getSelectionStartHandler()(event)
            }
          : undefined
      }
      onMouseEnter={
        rangeSelectionOn
          ? (event) => {
              if (isDataGridPortalEvent(event)) return
              cell.getSelectionExtendHandler()(event)
            }
          : undefined
      }
      className={cn(
        'align-middle',
        bodyCellSpacing,

        props.getCellStatus &&
          "data-[cell-status=invalid]:after:border-t-destructive data-[cell-status]:relative data-[cell-status]:after:absolute data-[cell-status]:after:end-0 data-[cell-status]:after:top-0 data-[cell-status]:after:size-0 data-[cell-status]:after:border-s-[5px] data-[cell-status]:after:border-t-[5px] data-[cell-status]:after:border-s-transparent data-[cell-status]:after:content-[''] data-[cell-status=dirty]:after:border-t-amber-500",
        props.tableLayout?.cellBorder && 'border-e',

        props.tableLayout?.cellBorder &&
          props.tableLayout.columnsResizable &&
          (props.tableLayout.columnsPinnable ||
            !hasDataGridTableRightPinnedColumns(table)) &&
          !isPinned &&
          column.getIsLastColumn('center') &&
          'border-e-0',
        props.tableLayout?.columnsResizable &&
          column.getCanResize() &&
          !cellSelectionOn &&
          'truncate',
        cell.column.columnDef.meta?.cellClassName,
        props.tableLayout?.columnsPinnable &&
          column.getCanPin() &&
          cn(
            'data-pinned:isolate data-pinned:bg-[color:var(--data-grid-surface,var(--data-grid-card-surface,var(--background)))]',
            '[&[data-pinned=start][data-last-col=start]]:shadow-[inset_calc(-1px*var(--data-grid-dir,1))_0_0_0_var(--border)]',
            '[&[data-pinned=end][data-last-col=end]]:shadow-[inset_calc(1px*var(--data-grid-dir,1))_0_0_0_var(--border)]',
          ),
        edges.isFirst || edges.isLast ? props.tableClassNames?.edgeCell : '',
        selection && dataGridCellSelectionCellClasses,
      )}
    >
      {/* With cell selection on, the td must not clip (its ::before paints
          the selection chrome 1px outside the cell), so the resize
          truncation moves to an inner wrapper that clips at the same
          boundary the td used to. */}
      {cellSelectionOn &&
      props.tableLayout?.columnsResizable &&
      column.getCanResize() ? (
        <div
          className={bodyCellTruncateWrapVariants({
            size: props.tableLayout.dense ? 'dense' : 'default',
          })}
        >
          {children}
        </div>
      ) : (
        children
      )}
      {props.tableLayout?.cellFillHandle &&
        selection?.['data-cell-edge-bottom'] &&
        selection['data-cell-edge-right'] && (
          <span
            data-slot="data-grid-cell-fill-handle"

            className={cn(
              'absolute z-10 cursor-crosshair in-data-[cell-editing]:hidden in-data-[cell-selecting]:hidden',
              props.tableLayout.cellFillHandleVariant === 'ring'
                ? 'border-ring bg-bg -end-[5px] -bottom-[5px] size-[11px] rounded-full border-2 in-[td:has(+[data-slot=data-grid-table-fill-body-cell]+td[data-pinned])]:end-0 in-[td:has(+[data-slot=data-grid-table-fill-body-cell]:last-child)]:end-0 in-[td:has(+td[data-pinned])]:end-0 in-[td:last-child]:end-0 in-[tr:last-child]:bottom-0'
                : props.tableLayout.cellFillHandleVariant === 'square'
                  ? 'bg-primary end-0 bottom-0 size-[5px]'
                  : 'bg-primary border-background end-0 bottom-0 size-[9px] rounded-full border',
              props.tableClassNames?.cellFillHandle,
            )}
          />
        )}
    </td>
  )

  if (!cellSelectionOn) return renderTd(null)

  return (
    <Subscribe
      source={table.atoms.cellSelection}
      selector={() => getDataGridCellSelectionCellAttrs(cell)}
    >
      {(selection) => renderTd(selection)}
    </Subscribe>
  )
}

function DataGridTableRenderedRow<TData extends object>({
  row,
  pinnedBoundary,
  rowRef,
  rowIndex,
  centerWindow,
}: {
  row: Row<DataGridFeatures, TData>
  pinnedBoundary?: DataGridTablePinnedBoundary
  rowRef?: React.Ref<HTMLTableRowElement>

  rowIndex?: number

  centerWindow?: { start: number; end: number }
}) {
  const { props, table } = useDataGrid()
  const startVisibleCells = row.getStartVisibleCells()
  const centerVisibleCells = row.getCenterVisibleCells()
  const endVisibleCells = row.getEndVisibleCells()
  const hasRightPinnedColumns = hasDataGridTableRightPinnedColumns(table)

  const windowedCenterCells = centerWindow
    ? centerVisibleCells.slice(centerWindow.start, centerWindow.end + 1)
    : centerVisibleCells

  const leadingSpacerSpan = centerWindow ? centerWindow.start : 0

  const trailingSpacerSpan = centerWindow
    ? Math.max(0, centerVisibleCells.length - 1 - centerWindow.end)
    : 0

  return (
    <Fragment>
      <DataGridTableBodyRow
        row={row}
        pinnedBoundary={pinnedBoundary}
        rowRef={rowRef}
        dataIndex={rowIndex}
      >
        {startVisibleCells.map(
          (cell: Cell<DataGridFeatures, TData, unknown>) => (
            <DataGridTableBodyRowCell cell={cell} key={cell.id}>
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </DataGridTableBodyRowCell>
          ),
        )}
        {/* The spacers are the only cells added and removed on every column
            shift, so they carry no data-slot: a common `[data-slot] ~
            [data-slot]` rule (button groups) would otherwise flag every row,
            and each shift would restyle the whole grid. */}
        {leadingSpacerSpan > 0 && (
          <td
            aria-hidden="true"
            data-col-spacer="start"
            colSpan={leadingSpacerSpan}
          />
        )}
        {windowedCenterCells.map(
          (cell: Cell<DataGridFeatures, TData, unknown>, cellIndex) => (
            <DataGridTableBodyRowCell
              cell={cell}
              key={cell.id}
              columnIndex={
                centerWindow ? centerWindow.start + cellIndex : undefined
              }
            >
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </DataGridTableBodyRowCell>
          ),
        )}
        {trailingSpacerSpan > 0 && (
          <td
            aria-hidden="true"
            data-col-spacer="end"
            colSpan={trailingSpacerSpan}
          />
        )}
        {props.tableLayout?.columnsResizable && hasRightPinnedColumns ? (
          <DataGridTableFillBodyCell />
        ) : null}
        {endVisibleCells.map((cell: Cell<DataGridFeatures, TData, unknown>) => (
          <DataGridTableBodyRowCell cell={cell} key={cell.id}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </DataGridTableBodyRowCell>
        ))}
        {props.tableLayout?.columnsResizable && !hasRightPinnedColumns ? (
          <DataGridTableFillBodyCell />
        ) : null}
      </DataGridTableBodyRow>
      {row.getIsExpanded() && <DataGridTableBodyRowExpandded row={row} />}
    </Fragment>
  )
}

function DataGridTableEmpty() {
  const { i18n, table, props } = useDataGrid()
  const stopObserverRef = useRef<(() => void) | null>(null)

  const visibleColumnCount =
    getDataGridTableOrderedVisibleColumns(table).length +
    (props.tableLayout?.columnsResizable ? 1 : 0)

  const handleMessageRef = useCallback((node: HTMLDivElement | null) => {
    stopObserverRef.current?.()
    stopObserverRef.current = null

    if (!node || typeof ResizeObserver === 'undefined') return

    const scrollViewport =
      getDataGridScrollAreaViewport(node) ??
      node.closest('[data-slot="data-grid-table-viewport"]')?.parentElement

    if (!scrollViewport) return

    const measure = () => {
      const overflows =
        scrollViewport.scrollWidth > scrollViewport.clientWidth + 0.5

      node.style.width = overflows ? `${scrollViewport.clientWidth}px` : ''
    }

    measure()

    const observer = new ResizeObserver(measure)
    observer.observe(scrollViewport)
    const tableNode = node.closest('table')

    if (tableNode) observer.observe(tableNode)
    stopObserverRef.current = () => observer.disconnect()
  }, [])

  return (
    <tr>
      <td
        colSpan={Math.max(visibleColumnCount, 1)}
        className="text-fg-muted py-6 text-center text-body"
      >
        <div
          ref={handleMessageRef}
          data-slot="data-grid-table-empty"
          className="sticky start-0"
        >
          {props.emptyMessage || i18n.labels.empty}
        </div>
      </td>
    </tr>
  )
}

function DataGridTableLoader() {
  const { i18n, props } = useDataGrid()

  return (
    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
      <div className="text-fg-muted bg-surface rounded-lg flex items-center gap-2 border px-4 py-2 text-body leading-none font-medium">
        <Spinner size={20} className="opacity-60" />
        {props.loadingMessage || i18n.labels.loading}
      </div>
    </div>
  )
}

function DataGridTableRowPin<TData extends object>({
  row,
}: {
  row: Row<DataGridFeatures, TData>
}) {
  const { i18n } = useDataGrid()
  const isPinned = row.getIsPinned()

  return (
    <button
      type="button"
      aria-label={isPinned ? i18n.labels.unpinRow : i18n.labels.pinRow}
      onClick={(event) => {
        event.stopPropagation()

        if (isPinned) {
          row.pin(false)
        } else {
          row.pin('top')
        }
      }}
      className={cn(
        'text-fg-muted hover:text-fg rounded-lg inline-flex size-7 items-center justify-center transition-colors',
        isPinned && 'text-fg',
      )}
    >
      {isPinned ? (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="currentColor"
          stroke="none"
        >
          <path d="M16 2l4.585 4.586-2.122 2.121L17.05 7.293l-3.535 3.536 1.413 5.658-2.12 2.121-4.244-4.243L4.322 18.6l-1.414-1.41 4.242-4.244-4.243-4.243 2.122-2.121 5.656 1.414 3.536-3.536-1.414-1.414z" />
        </svg>
      ) : (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <line x1="12" y1="17" x2="12" y2="22" />
          <path d="M5 17h14v-1.76a2 2 0 00-1.11-1.79l-1.78-.9A2 2 0 0115 10.76V6h1a2 2 0 000-4H8a2 2 0 000 4h1v4.76a2 2 0 01-1.11 1.79l-1.78.9A2 2 0 005 15.24z" />
        </svg>
      )}
    </button>
  )
}

function DataGridTableRowSelect<TData extends object>({
  row,
}: {
  row: Row<DataGridFeatures, TData>
}) {
  const { i18n } = useDataGrid()

  return (
    <Subscribe source={row.table.atoms.rowSelection}>
      {() => (
        <>
          <Checkbox
            checked={row.getIsSelected()}
            indeterminate={row.getIsSomeSelected() && !row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            onClick={(event) => {
              event.stopPropagation()
            }}
            aria-label={i18n.labels.selectRow}
            className="align-[inherit]"
          />
        </>
      )}
    </Subscribe>
  )
}

function DataGridTableRowSelectAll() {
  const { i18n, table, recordCount, isLoading } = useDataGrid()

  return (
    <Subscribe source={table.atoms.rowSelection}>
      {() => {
        const isAllSelected = table.getIsAllPageRowsSelected()
        const isSomeSelected = table.getIsSomePageRowsSelected()

        return (
          <Checkbox
            checked={isAllSelected}
            indeterminate={isSomeSelected && !isAllSelected}
            disabled={isLoading || recordCount === 0}
            onCheckedChange={(value) =>
              table.toggleAllPageRowsSelected(!!value)
            }
            aria-label={i18n.labels.selectAll}
            className="align-[inherit]"
          />
        )
      }}
    </Subscribe>
  )
}

function DataGridTableRowExpand<TData extends object>({
  row,
  indent = 20,
  className,
  children,
}: {
  row: Row<DataGridFeatures, TData>

  indent?: number
  className?: string

  children?: ReactNode
}) {
  const { i18n, props } = useDataGrid()
  const isExpanded = row.getIsExpanded()
  const controlSize = props.tableLayout?.dense ? 'size-6' : 'size-7'

  return (
    <span
      data-slot="data-grid-table-row-expand"
      style={getDataGridTreeIndentStyle(row, indent)}
      className={cn(
        'inline-flex shrink-0 items-center ps-(--data-grid-tree-padding) align-middle',
        className,
      )}
    >
      {row.getCanExpand() ? (
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-label={
            isExpanded ? i18n.labels.collapseRow : i18n.labels.expandRow
          }
          onClick={(event) => {
            event.stopPropagation()
            row.toggleExpanded()
          }}
          className={cn(
            'text-fg-muted hover:text-fg rounded-lg inline-flex items-center justify-center transition-colors',
            controlSize,
          )}
        >
          {children ?? (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="transition-transform duration-200 in-aria-[expanded=false]:-rotate-90 rtl:in-aria-[expanded=false]:rotate-90"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          )}
        </button>
      ) : (
        <span aria-hidden="true" className="w-2 shrink-0" />
      )}
    </span>
  )
}

function DataGridTableBodyRows<TData extends object>({
  table,
}: {
  table: DataGridTableInstance<TData>
}) {
  const { i18n, isLoading, props } = useDataGrid()
  const pagination = readDataGridTableState(table).pagination

  if (isLoading && props.loadingMode === 'skeleton' && pagination?.pageSize) {
    const leftVisibleColumns = table.getStartVisibleLeafColumns()
    const centerVisibleColumns = table.getCenterVisibleLeafColumns()
    const rightVisibleColumns = table.getEndVisibleLeafColumns()
    const hasRightPinnedColumns = hasDataGridTableRightPinnedColumns(table)

    return (
      <>
        {Array.from({ length: pagination.pageSize }).map((_, rowIndex) => (
          <DataGridTableBodyRowSkeleton key={rowIndex}>
            {[...leftVisibleColumns, ...centerVisibleColumns].map((column) => (
              <DataGridTableBodyRowSkeletonCell column={column} key={column.id}>
                {column.columnDef.meta?.skeleton}
              </DataGridTableBodyRowSkeletonCell>
            ))}
            {props.tableLayout?.columnsResizable && hasRightPinnedColumns ? (
              <DataGridTableFillBodyCell />
            ) : null}
            {rightVisibleColumns.map((column) => (
              <DataGridTableBodyRowSkeletonCell column={column} key={column.id}>
                {column.columnDef.meta?.skeleton}
              </DataGridTableBodyRowSkeletonCell>
            ))}
            {props.tableLayout?.columnsResizable && !hasRightPinnedColumns ? (
              <DataGridTableFillBodyCell />
            ) : null}
          </DataGridTableBodyRowSkeleton>
        ))}
      </>
    )
  }

  if (isLoading && props.loadingMode === 'spinner') {
    return (
      <tr>
        <td
          colSpan={
            getDataGridTableOrderedVisibleColumns(table).length +
            (props.tableLayout?.columnsResizable ? 1 : 0)
          }
          className="p-8"
        >
          <div className="flex items-center justify-center">
            <Spinner size={20} className="mr-3 -ml-1 text-fg-muted" />
            {props.loadingMessage || i18n.labels.loading}
          </div>
        </td>
      </tr>
    )
  }

  const resolvedRows = getDataGridTableResolvedRows(
    table,
    props.tableLayout?.rowsPinnable,
  )

  if (!resolvedRows.length) return <DataGridTableEmpty />

  return (
    <>
      {resolvedRows.map(({ row, pinnedBoundary }) => (
        <DataGridTableRenderedRow
          key={row.id}
          row={row}
          pinnedBoundary={pinnedBoundary}
        />
      ))}
    </>
  )
}

// SAFETY: `memo` keeps the component's props but drops its generic parameter,

const MemoizedDataGridTableBodyRows = memo(
  DataGridTableBodyRows,
  (_prev, next) =>
    !!readDataGridTableState(next.table).columnResizing?.isResizingColumn ||
    next.table._isSelectingCells === true,
) as typeof DataGridTableBodyRows

function DataGridTableHeader() {
  const { table, props } = useDataGrid()
  const mergedHeaderGroups = getDataGridTableMergedHeaderGroups(table)
  const hasRightPinnedColumns = hasDataGridTableRightPinnedColumns(table)

  return (
    <DataGridTableViewport>
      <DataGridTableBase>
        <DataGridTableHead>
          {mergedHeaderGroups.map((headerGroup, rowIndex) => {
            const fillHeadCell =
              props.tableLayout?.columnsResizable && rowIndex === 0 ? (
                <DataGridTableFillHeadCell
                  rowSpan={mergedHeaderGroups.length}
                />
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
                {[
                  ...headerGroup.startHeaders,
                  ...headerGroup.centerHeaders,
                ].map(renderHeadCell)}
                {hasRightPinnedColumns ? fillHeadCell : null}
                {headerGroup.endHeaders.map(renderHeadCell)}
                {!hasRightPinnedColumns ? fillHeadCell : null}
              </DataGridTableHeadRow>
            )
          })}
        </DataGridTableHead>
      </DataGridTableBase>
    </DataGridTableViewport>
  )
}

function DataGridTable({
  footerContent,
  renderHeader = true,
}: {
  footerContent?: ReactNode
  renderHeader?: boolean
}) {
  const { table, props } = useDataGrid()
  const mergedHeaderGroups = getDataGridTableMergedHeaderGroups(table)
  const hasRightPinnedColumns = hasDataGridTableRightPinnedColumns(table)

  return (
    <DataGridTableViewport>
      <DataGridTableBase>
        {renderHeader && (
          <DataGridTableHead>
            {mergedHeaderGroups.map((headerGroup, rowIndex) => {
              const fillHeadCell =
                props.tableLayout?.columnsResizable && rowIndex === 0 ? (
                  <DataGridTableFillHeadCell
                    rowSpan={mergedHeaderGroups.length}
                  />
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
                <DataGridTableHeadRow
                  key={headerGroup.id}
                  rowId={headerGroup.id}
                >
                  {[
                    ...headerGroup.startHeaders,
                    ...headerGroup.centerHeaders,
                  ].map(renderHeadCell)}
                  {hasRightPinnedColumns ? fillHeadCell : null}
                  {headerGroup.endHeaders.map(renderHeadCell)}
                  {!hasRightPinnedColumns ? fillHeadCell : null}
                </DataGridTableHeadRow>
              )
            })}
          </DataGridTableHead>
        )}

        {renderHeader &&
          (props.tableLayout?.stripped || !props.tableLayout?.rowBorder) && (
            <DataGridTableRowSpacer />
          )}

        <DataGridTableBody>
          <MemoizedDataGridTableBodyRows table={table} />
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

export {
  DataGridTable,
  DataGridTableAddRow,
  DataGridTableBase,
  DataGridTableBody,
  DataGridTableBodyRow,
  DataGridTableBodyRowCell,
  DataGridTableBodyRowExpandded,
  DataGridTableRenderedRow,
  DataGridTableBodyRowSkeleton,
  DataGridTableBodyRowSkeletonCell,
  DataGridTableEmpty,
  DataGridTableFillBodyCell,
  DataGridTableFillHeadCell,
  DataGridTableFoot,
  DataGridTableFootRow,
  DataGridTableFootRowCell,
  DataGridTableHeader,
  DataGridTableHead,
  DataGridTableHeadRow,
  DataGridTableHeadRowCell,
  DataGridTableHeadRowCellResize,
  DataGridTableLoader,
  DataGridTableRowExpand,
  DataGridTableRowPin,
  DataGridTableRowSelect,
  DataGridTableRowSelectAll,
  DataGridTableRowSpacer,
  DataGridTableViewport,
  // react-doctor-disable-next-line react-doctor/only-export-components -- picks the header a resize handle drives, which the virtual grid's head renderer also imports; one registry item stays one file.
  getDataGridHeadCellResizeHeader,
  // react-doctor-disable-next-line react-doctor/only-export-components -- builds the calc() a spanning head cell is sized from, so it belongs with the cell that uses it.
  getDataGridHeadCellSizeVar,
  // react-doctor-disable-next-line react-doctor/only-export-components -- resolves the grid's own scroll viewport, the box the virtual grid's virtualizer binds to as well.
  getDataGridScrollAreaViewport,
  // react-doctor-disable-next-line react-doctor/only-export-components -- merges the pinning families' header rows, the same head the virtual grid renders.
  getDataGridTableMergedHeaderGroups,
  // react-doctor-disable-next-line react-doctor/only-export-components -- renders one head cell's content for both table layouts.
  renderDataGridTableHeadCellContent,
  // react-doctor-disable-next-line react-doctor/only-export-components -- the sticky offsets and widths every pinned cell needs, placeholders included.
  getPinningStyles,
  // react-doctor-disable-next-line react-doctor/only-export-components -- resolves the body's pinned, centre and bottom row order beside the table that renders it.
  getDataGridTableResolvedRows,
  // react-doctor-disable-next-line react-doctor/only-export-components -- splits the row model into the pinning families the head, body and virtual body all read.
  getDataGridTableRowSections,
  // react-doctor-disable-next-line react-doctor/only-export-components -- the documented indent contract consumer cells reuse; a value, not a component.
  getDataGridTreeIndentStyle,
  // react-doctor-disable-next-line react-doctor/only-export-components -- the one predicate the head, body, foot and virtual rows gate the fill strip on.
  hasDataGridTableRightPinnedColumns,
}

export type { DataGridTablePinnedBoundary }
