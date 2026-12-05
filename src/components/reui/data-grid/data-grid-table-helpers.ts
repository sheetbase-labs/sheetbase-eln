import type { CSSProperties } from 'react'
import { flexRender } from '@tanstack/react-table'
import type { Column, Header, Row } from '@tanstack/react-table'

import { getDataGridHeaderSpans } from './data-grid'
import type { DataGridFeatures, DataGridTableInstance } from './data-grid'

function readDataGridTableState<TData extends object>(
  table: DataGridTableInstance<TData>,
): Partial<DataGridTableInstance<TData>['state']> {
  return table.state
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
  // SAFETY: React's CSSProperties omits custom properties by design.
  return {
    '--data-grid-tree-padding': `${row.depth * indent}px`,
  } as CSSProperties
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

function hasDataGridTableRightPinnedColumns<TData extends object>(
  table: DataGridTableInstance<TData>,
) {
  return (readDataGridTableState(table).columnPinning?.end.length ?? 0) > 0
}

export {
  getDataGridHeadCellResizeHeader,
  getDataGridHeadCellSizeVar,
  getDataGridScrollAreaViewport,
  getDataGridTableMergedHeaderGroups,
  getDataGridTableResolvedRows,
  getDataGridTableRowSections,
  getDataGridTreeIndentStyle,
  getPinningStyles,
  hasDataGridTableRightPinnedColumns,
  readDataGridTableState,
  renderDataGridTableHeadCellContent,
}

export type { DataGridTablePinnedBoundary, DataGridTableRowSections }
