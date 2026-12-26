import { useAutoOpenDialog } from '#/components/shell/page-create'

import { useColumnFilter } from '#/components/inventory/column-filter'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import {
  ListHeader,
  ListToolbar,
  ReadOnlyNote,
} from '#/components/inventory/list'
import { useListArrange } from '#/components/inventory/list-arrange'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { ownerColumn, useOwnerNames } from '#/components/inventory/list-columns'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { ObjectLink } from '#/components/ui/object-link'
import { useOpenRow } from '#/components/workspace/workspace-navigation'
import { Status } from '#/components/ui/status'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'
import { now as appNow } from '#/lib/clock'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchManifestCounts,
  fetchShipments,
  isOpenShipment,
  shipmentKeys,
  shipmentPath,
  shipmentReference,
} from '#/lib/shipments'
import type { ShipmentRow } from '#/lib/shipments'

import { NewShipmentDialog } from './shipment-dialogs'
import { isLate, shipmentStatusLabel, shipmentText } from './shipments-shared'
import { toneOf } from '#/lib/status-tone'

/** On a narrow screen the date outlasts who carries it. */
const KEEP = ['expected']

const tabSchema = z.enum(['open', 'received', 'all'])

type Tab = z.infer<typeof tabSchema>

function matchesSearch(text: string, needle: string): boolean {
  return text.includes(needle)
}

function inTabOf(rows: ShipmentRow[], tab: Tab): ShipmentRow[] {
  if (tab === 'open') return rows.filter((s) => isOpenShipment(s.status))

  if (tab === 'received') return rows.filter((s) => s.status === 'received')

  return rows
}

function emptyTitleFor(tab: Tab, filtered: boolean): string {
  if (filtered) return t('shipments.empty.filtered')

  if (tab === 'open') return t('shipments.empty.open')

  if (tab === 'received') return t('shipments.empty.received')

  return t('shipments.empty.all')
}

function carrierText(shipment: ShipmentRow): string {
  return [shipment.carrier, shipment.tracking_reference]
    .filter(Boolean)
    .join(' · ')
}

function shipmentColumns(
  itemCounts: Map<string, number> | undefined,
  today: string,
  owners: ReadonlyMap<string, string> | undefined,
): RegistryColumn<ShipmentRow>[] {
  return [
    {
      id: 'number',
      header: t('shipments.columns.number'),
      size: 110,
      accessorFn: (s) => shipmentReference(s.number),
      cell: ({ row }) => (
        <ObjectLink
          kind="shipment"
          id={shipmentReference(row.original.number)}
          identifier={shipmentReference(row.original.number)}
        />
      ),
    },
    {
      id: 'direction',
      header: t('shipments.columns.direction'),
      size: 110,
      accessorFn: (s) => t(`shipments.directions.${s.direction}`),
      cell: ({ row }) => (
        <span>{t(`shipments.directions.${row.original.direction}`)}</span>
      ),
    },
    {
      id: 'counterparty',
      header: t('shipments.columns.counterparty'),
      size: 240,
      accessorFn: (s) => s.counterparty,
      meta: { grow: true },
      cell: ({ row }) => (
        <span className="truncate text-fg">{row.original.counterparty}</span>
      ),
    },
    {
      id: 'items',
      header: t('shipments.columns.items'),
      size: 100,
      accessorFn: (s) => itemCounts?.get(s.id) ?? 0,
      meta: { phone: 'fact' },
      cell: ({ row }) => (
        <span className="num text-fg-muted">
          {itemCounts?.get(row.original.id) ?? ''}
        </span>
      ),
    },
    {
      id: 'carrier',
      header: t('shipments.columns.carrier'),
      size: 200,
      accessorFn: carrierText,
      cell: ({ row }) => (
        <span className="truncate text-fg-muted">
          {carrierText(row.original)}
        </span>
      ),
    },
    {
      id: 'expected',
      header: t('shipments.columns.expected'),
      size: 150,
      accessorFn: (s) => s.expected_on ?? '',
      meta: { phone: 'fact' },
      cell: ({ row }) => (
        <span
          className={
            isLate(row.original, today) ? 'text-danger-text' : 'text-fg-muted'
          }
        >
          {row.original.expected_on ? formatDate(row.original.expected_on) : ''}
          {isLate(row.original, today) ? ` · ${t('shipments.overdue')}` : ''}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('shipments.columns.status'),
      size: 130,
      accessorFn: shipmentStatusLabel,
      cell: ({ row }) => (
        <Status tone={toneOf(row.original.status)}>
          {shipmentStatusLabel(row.original)}
        </Status>
      ),
    },
    ownerColumn((s) => s.created_by, owners),
  ]
}

function shipmentTabItems(
  counts: {
    open: number
    received: number
    all: number
  } | null,
) {
  const count = (value: number) => (counts === null ? undefined : value)

  return [
    {
      key: 'open',
      label: t('shipments.tabs.open'),
      count: count(counts?.open ?? 0),
    },
    {
      key: 'received',
      label: t('shipments.tabs.received'),
      count: count(counts?.received ?? 0),
    },
    {
      key: 'all',
      label: t('shipments.tabs.all'),
      count: count(counts?.all ?? 0),
    },
  ]
}

function ShipmentResults({
  isError,
  isPending,
  error,
  onRetry,
  visible,
  grid,
  columns,
  tab,
  filtered,
  newButton,
  canWrite,
  onRowClick,
}: {
  isError: boolean
  isPending: boolean
  error: Error | null | undefined
  onRetry: () => void
  visible: ShipmentRow[]
  grid: ListArrange<ShipmentRow>['grid']
  columns: RegistryColumn<ShipmentRow>[]
  tab: Tab
  filtered: boolean
  newButton: ReactNode
  canWrite: boolean
  onRowClick: (shipment: ShipmentRow) => void
}) {
  return (
    <>
      {isError ? (
        <ListLoadError
          list={t('common.lists.shipments')}
          error={error}
          onRetry={onRetry}
        />
      ) : isPending || visible.length > 0 ? (
        <RegistryGrid
          label={t('shipments.tableLabel')}
          {...grid}
          keepColumns={KEEP}
          phoneRows
          columns={columns}
          getRowId={(shipment) => shipment.id}
          selectable
          onRowClick={onRowClick}
          isLoading={isPending}
        />
      ) : (
        <div role="status" className="flex justify-center px-6">
          <EmptyState
            icon="move"
            title={emptyTitleFor(tab, filtered)}
            description={
              filtered || tab !== 'open'
                ? undefined
                : t('shipments.empty.openBody')
            }
            action={tab === 'open' ? (newButton ?? undefined) : undefined}
          />
        </div>
      )}
      {!canWrite && !isPending ? (
        <div className="px-6 pb-4">
          <ReadOnlyNote>{t('shipments.readOnly')}</ReadOnlyNote>
        </div>
      ) : null}
    </>
  )
}

export function ShipmentsPage({
  canWrite,
  autoOpen = false,
  onAutoOpened,
}: {
  canWrite: boolean
  autoOpen?: boolean
  onAutoOpened?: () => void
}) {
  const [tab, setTab] = useState<Tab>('open')
  const [q, setQ] = useState('')

  const [creating, setCreating] = useAutoOpenDialog(
    'shipment',
    autoOpen && canWrite,
    onAutoOpened,
    canWrite,
  )

  const navigate = useNavigate()

  const openShipment = useOpenRow<ShipmentRow>(
    navigate,
    (row) => shipmentPath(row.number),
    (row) => `${shipmentReference(row.number)} · ${row.counterparty}`,
  )

  const shipments = useQuery({
    queryKey: shipmentKeys.list,
    queryFn: () => fetchShipments(notebookDataClient),
    staleTime: 10_000,
  })

  const counts = useQuery({
    queryKey: shipmentKeys.counts,
    queryFn: () => fetchManifestCounts(notebookDataClient),
    staleTime: 10_000,
  })

  const all = useMemo(() => shipments.data ?? [], [shipments.data])
  const today = appNow().toISOString().slice(0, 10)

  const needle = q.trim().toLowerCase()

  const inTabRows = useMemo(
    () =>
      inTabOf(all, tab).filter(
        (s) => needle === '' || matchesSearch(shipmentText(s), needle),
      ),
    [all, tab, needle],
  )

  const owners = useOwnerNames()

  const columns = useMemo(
    () => shipmentColumns(counts.data, today, owners),
    [counts.data, today, owners],
  )

  const { filter, rows: visible } = useColumnFilter(columns, inTabRows, all)
  const arrange = useListArrange({ rows: visible, columns })

  const emptyNewButton = canWrite ? (
    <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
      {t('shipments.newShipment')}
    </Button>
  ) : null

  const countsByTab =
    shipments.data === undefined
      ? null
      : {
          open: all.filter((s) => isOpenShipment(s.status)).length,
          received: all.filter((s) => s.status === 'received').length,
          all: all.length,
        }

  const onTabChange = (value: string) => {
    const next = tabSchema.safeParse(value)

    if (next.success) setTab(next.data)
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListHeader
        title={t('shipments.title')}
        tabs={
          <Tabs
            mode="state"
            variant="strip"
            label={t('shipments.title')}
            value={tab}
            onValueChange={onTabChange}
            items={shipmentTabItems(countsByTab)}
          />
        }
      />
      <ListToolbar
        q={q}
        onSearch={setQ}
        placeholder={t('shipments.searchPlaceholder')}
        label={t('shipments.searchPlaceholder')}
        filter={filter}
        arrange={arrange}
      />
      <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
        <ShipmentResults
          isError={shipments.isError}
          isPending={shipments.isPending}
          error={shipments.error}
          onRetry={() => void shipments.refetch()}
          visible={visible}
          grid={arrange.grid}
          columns={columns}
          tab={tab}
          filtered={needle !== ''}
          newButton={emptyNewButton}
          canWrite={canWrite}
          onRowClick={openShipment}
        />
      </div>
      <NewShipmentDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}
