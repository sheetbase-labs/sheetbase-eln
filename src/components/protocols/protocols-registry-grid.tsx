import { useMemo } from 'react'
import { Person } from '#/components/ui/person'
import { Link } from '@tanstack/react-router'
import type { ListView } from '#/lib/list-views'
import type { ListArrange } from '#/components/inventory/list-arrange'
import type {
  ColumnDef,
  OnChangeFn,
  RowSelectionState,
  SortingState,
} from '@tanstack/react-table'

import type { DataGridFeatures } from '#/components/reui/data-grid/data-grid'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { BulkSelection } from '#/components/inventory/bulk-selection'
import { Status } from '#/components/ui/status'
import type { NotebookRecord } from '#/lib/notebook-data'
import { formatDate } from '#/lib/format-date'
import { t } from '#/copy'
import { protocolStatus } from './protocol-status'

export { protocolStatus } from './protocol-status'

export type { ProtocolStatus } from './protocol-status'

function compareRegistryText(a: string, b: string): number {
  return a.localeCompare(b, 'en-GB', { numeric: true })
}

export interface ProtocolsRegistryGridProps {
  rows: NotebookRecord[]

  ownerLabel: (userId: string) => string
  isLoading?: boolean
  sorting: SortingState
  onSortingChange: OnChangeFn<SortingState>

  view?: ListView
  rowSelection: RowSelectionState
  onRowSelectionChange: OnChangeFn<RowSelectionState>

  onOpen: (row: NotebookRecord, event?: React.MouseEvent) => void

  addedColumns?: ColumnDef<DataGridFeatures, NotebookRecord>[]

  bulk?: BulkSelection

  columns?: ColumnDef<DataGridFeatures, NotebookRecord>[]

  arranged?: ListArrange<NotebookRecord>['grid']
}

export function useProtocolColumns({
  ownerLabel,
  onOpen,
  addedColumns,
}: Pick<
  ProtocolsRegistryGridProps,
  'ownerLabel' | 'onOpen' | 'addedColumns'
>): ColumnDef<DataGridFeatures, NotebookRecord>[] {
  const baseColumns = useMemo<ColumnDef<DataGridFeatures, NotebookRecord>[]>(
    () => [
      {
        id: 'identifier',
        accessorFn: (p) => p.identifier,
        header: t('library.protocols.protocolsRegistryGrid.id'),
        enableHiding: false,
        sortFn: (rowA, rowB) =>
          compareRegistryText(
            rowA.original.identifier,
            rowB.original.identifier,
          ),
        cell: ({ row }) => (
          <span className="mono">{row.original.identifier}</span>
        ),
      },
      {
        id: 'title',
        accessorFn: (p) => p.title,
        header: t('library.protocols.protocolsRegistryGrid.protocol'),
        size: 240,
        sortFn: (rowA, rowB) =>
          compareRegistryText(rowA.original.title, rowB.original.title),
        cell: ({ row }) => (
          <Link
            to="/protocols/$protocolId"
            params={{ protocolId: row.original.id }}
            onClick={(event) => onOpen(row.original, event)}
          >
            {row.original.title}
          </Link>
        ),
      },
      {
        id: 'status',
        accessorFn: (p) => protocolStatus(p.status).label,
        header: t('library.protocols.protocolsRegistryGrid.status'),
        sortFn: (rowA, rowB) =>
          compareRegistryText(
            protocolStatus(rowA.original.status).label,
            protocolStatus(rowB.original.status).label,
          ),
        cell: ({ row }) => {
          const status = protocolStatus(row.original.status)

          return <Status tone={status.tone}>{status.label}</Status>
        },
      },
      {
        id: 'owner',
        accessorFn: (p) => ownerLabel(p.createdByUserId),
        header: t('library.protocols.protocolsRegistryGrid.owner'),
        meta: { cellClassName: 'text-fg-muted', hideWhenUniform: true },
        cell: ({ row }) => (
          <Person
            name={ownerLabel(row.original.createdByUserId)}
            userId={row.original.createdByUserId}
          />
        ),
        sortFn: (rowA, rowB) =>
          compareRegistryText(
            ownerLabel(rowA.original.createdByUserId),
            ownerLabel(rowB.original.createdByUserId),
          ),
      },
      {
        id: 'updatedAt',
        accessorFn: (p) => p.updatedAt,
        header: t('library.protocols.protocolsRegistryGrid.updated'),
        meta: {
          ...rightAligned<NotebookRecord>().meta,
          cellClassName: 'text-right text-fg-muted',
        },
        sortFn: (rowA, rowB) =>
          compareRegistryText(rowA.original.updatedAt, rowB.original.updatedAt),
        cell: ({ row }) => formatDate(row.original.updatedAt),
      },
    ],
    [ownerLabel, onOpen],
  )

  const columns = useMemo(
    () =>
      addedColumns?.length
        ? [
            ...baseColumns.slice(0, -1),
            ...addedColumns,
            ...baseColumns.slice(-1),
          ]
        : baseColumns,
    [baseColumns, addedColumns],
  )

  return columns
}

export function ProtocolsRegistryGrid({
  rows,
  ownerLabel,
  isLoading = false,
  sorting,
  onSortingChange,
  view,
  rowSelection,
  onRowSelectionChange,
  onOpen,
  addedColumns,
  bulk,
  columns: given,
  arranged,
}: ProtocolsRegistryGridProps) {
  const own = useProtocolColumns({ ownerLabel, onOpen, addedColumns })
  const columns = given ?? own

  return (
    <RegistryGrid
      phoneRows={false}
      className="max-md:hidden"
      label={t('library.protocols.protocolsRegistryGrid.protocols')}
      rows={arranged?.rows ?? rows}
      stableWidths={arranged?.stableWidths}
      keepColumns={arranged?.keepColumns}
      columns={columns}
      getRowId={(p) => p.id}
      bulk={bulk}
      rowLabel={(p) => p.identifier}
      rowSelection={rowSelection}
      onRowSelectionChange={onRowSelectionChange}
      onRowClick={onOpen}
      sorting={sorting}
      onSortingChange={onSortingChange}
      view={view}
      isLoading={isLoading}
    />
  )
}
