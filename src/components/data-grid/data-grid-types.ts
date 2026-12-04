import {
  columnVisibilityFeature,
  metaHelper,
  rowSortingFeature,
  tableFeatures,
} from '@tanstack/react-table'
import type { ColumnDef, RowData, TableFeatures } from '@tanstack/react-table'

import type {
  DataGridFilterOperator,
  DataGridScalar,
  DataGridValueFormat,
} from '#/lib/data-grid'

export interface DataGridColumnMeta {
  dataGridFormat?: DataGridValueFormat
}

export const dataGridFieldFeatures = tableFeatures({
  columnVisibilityFeature,
  rowSortingFeature,
  columnMeta: metaHelper<DataGridColumnMeta>(),
})

export type DataGridFieldFeatures = typeof dataGridFieldFeatures

export interface DataGridFieldFilter {
  type: 'text' | 'select'
  placeholder?: string
  operators: { value: DataGridFilterOperator; label: string }[]
  options?: { value: DataGridScalar; label: string }[]
}

export interface DataGridField<
  TData extends RowData,
  TFeatures extends TableFeatures = DataGridFieldFeatures,
> {
  id: string
  label: string
  column?: ColumnDef<TFeatures, TData, unknown> | false
  filter?: DataGridFieldFilter
  groupable: boolean
}

export interface DataGridIncrementalRows {
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  loadError?: unknown
}
