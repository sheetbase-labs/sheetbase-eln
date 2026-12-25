import type { ReactNode } from 'react'
import type { ReactTable } from '@tanstack/react-table'
import {
  cellSelectionFeature,
  columnFacetingFeature,
  columnFilteringFeature,
  columnOrderingFeature,
  columnPinningFeature,
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createExpandedRowModel,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  metaHelper,
  rowExpandingFeature,
  rowPaginationFeature,
  rowPinningFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_alphanumericCaseSensitive,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  sortFn_textCaseSensitive,
  tableFeatures,
} from '@tanstack/react-table'
import type { DataGridValue } from '#/lib/data-grid'

export interface DataGridColumnCellEdit<TData> {
  editable?: boolean | ((row: TData) => boolean)

  parse?: (raw: string, row: TData) => DataGridValue

  format?: (value: DataGridValue, row: TData) => string

  clearValue?: unknown

  control?: 'text' | 'textarea'
}

export interface DataGridColumnMeta<TData> {
  headerTitle?: string
  headerClassName?: string
  cellClassName?: string
  skeleton?: ReactNode
  expandedContent?: (row: TData) => ReactNode
  autoSize?: boolean

  exportValue?: (row: TData) => string | number | boolean | null | undefined

  headerColSpan?: number
  cellEdit?: DataGridColumnCellEdit<TData>

  fillWidth?: boolean

  grow?: boolean

  /** A secondary column that keeps its declared width and ends in an ellipsis,
   * so the name beside it gets the room. */
  keepSize?: boolean

  /** The width that shows the longest value whole. Spare width goes to these
   * columns before the name takes it. */
  fullSize?: number

  /** The part this column plays on a phone row, when its id does not say. */
  phone?: 'name' | 'status' | 'fact' | 'control' | 'skip'

  /** Drop the column while every row shows the same value: it says nothing. */
  hideWhenUniform?:
    boolean | ((row: TData) => string | number | boolean | null | undefined)
}

export const dataGridFeatures = tableFeatures({
  columnVisibilityFeature,
  columnOrderingFeature,
  columnPinningFeature,
  columnSizingFeature,

  columnResizingFeature,
  columnFilteringFeature,

  columnFacetingFeature,

  globalFilteringFeature,
  rowSortingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowExpandingFeature,
  rowPinningFeature,

  cellSelectionFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),

  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    alphanumericCaseSensitive: sortFn_alphanumericCaseSensitive,
    basic: sortFn_basic,
    datetime: sortFn_datetime,
    text: sortFn_text,
    textCaseSensitive: sortFn_textCaseSensitive,
  },
  columnMeta: metaHelper<DataGridColumnMeta<any>>(),
})

export type DataGridFeatures = typeof dataGridFeatures

export type DataGridTableInstance<TData extends object> = ReactTable<
  DataGridFeatures,
  TData
>
