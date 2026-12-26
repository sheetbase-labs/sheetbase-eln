import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { RecordProperties } from '#/components/record-page/record-side-panel'
import { Checkbox } from '#/components/ui/checkbox'
import { Input } from '#/components/ui/input'
import { ObjectLink } from '#/components/ui/object-link'
import { Status } from '#/components/ui/status'
import { TableBox } from '#/components/ui/table'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient, recordKindLabel } from '#/lib/notebook-data'
import { useRecordKindNames } from '#/lib/record-kind-names'
import type { ShipmentItem, ShipmentRow } from '#/lib/shipments'

export function ShipmentFacts({ shipment }: { shipment: ShipmentRow }) {
  const facts: Array<[string, string]> = [
    [t('shipments.detail.carrier'), shipment.carrier ?? ''],
    [t('shipments.detail.tracking'), shipment.tracking_reference ?? ''],
    [
      t('shipments.detail.shipped'),
      shipment.shipped_on ? formatDate(shipment.shipped_on) : '',
    ],
    [
      t('shipments.detail.expected'),
      shipment.expected_on ? formatDate(shipment.expected_on) : '',
    ],
    [
      shipment.direction === 'outbound'
        ? t('shipments.detail.delivered')
        : t('shipments.detail.receivedOn'),
      shipment.received_at
        ? formatDate(shipment.received_at, { time: true })
        : '',
    ],
    [t('shipments.detail.condition'), shipment.condition_note ?? ''],
    [t('shipments.detail.notes'), shipment.notes ?? ''],
    [t('shipments.detail.cancelReason'), shipment.cancel_reason ?? ''],
  ]

  return (
    <RecordProperties
      items={facts.map(([label, value]) => ({ label, value, wrap: true }))}
    />
  )
}

/** Samples and materials have their own pages; any other record opens as a record. */
function linkKind(kind: string | null): string {
  return kind === 'sample' || kind === 'material' ? kind : 'record'
}

function ReceivedStatus({ item }: { item: ShipmentItem }) {
  if (item.received === null) return null

  if (item.received) {
    return <Status tone="ok">{t('shipments.detail.arrived')}</Status>
  }

  return (
    <Status tone="bad">
      {item.received_note
        ? `${t('shipments.detail.missing')}: ${item.received_note}`
        : t('shipments.detail.missing')}
    </Status>
  )
}

type ManifestRow = ShipmentItem & {
  arrivedNow: boolean
  noteNow: string
  onArrived: (arrived: boolean) => void
  onNote: (note: string) => void
}

function ItemId({ item }: { item: ShipmentItem }) {
  if (!item.identifier) return null

  return item.record_id ? (
    <ObjectLink
      kind={linkKind(item.kind)}
      id={item.record_id}
      identifier={item.identifier}
    />
  ) : (
    <span className="mono text-fg-muted">{item.identifier}</span>
  )
}

const amountOf = (item: ShipmentItem) =>
  item.quantity == null
    ? ''
    : `${Number(item.quantity)} ${item.unit ?? ''}`.trim()

const itemColumns: RegistryColumn<ManifestRow>[] = [
  {
    id: 'identifier',
    header: t('shipments.columns.number'),
    accessorFn: (item) => item.identifier ?? '',
    size: 90,
    cell: ({ row }) => <ItemId item={row.original} />,
  },
  {
    id: 'item',
    header: t('shipments.detail.columns.item'),
    accessorFn: (item) => item.title,
    meta: { grow: true },
  },
  {
    id: 'kind',
    header: t('shipments.detail.columns.kind'),
    accessorFn: (item) => (item.kind ? recordKindLabel(item.kind) : ''),
    size: 100,
  },
  {
    id: 'amount',
    header: t('shipments.detail.columns.amount'),
    accessorFn: amountOf,
    size: 80,
  },
  {
    id: 'note',
    header: t('shipments.detail.columns.note'),
    accessorFn: (item) => item.note ?? '',
    size: 160,
  },
]

// The columns never change while someone types, so the note keeps its focus:
// what each row holds and does travels in the row.
const readColumns: RegistryColumn<ManifestRow>[] = [
  ...itemColumns,
  {
    id: 'arrived',
    header: t('shipments.detail.columns.arrived'),
    accessorFn: (item) => item.received,
    size: 130,
    meta: { phone: 'status' },
    cell: ({ row }) => <ReceivedStatus item={row.original} />,
  },
]

const receiveColumns: RegistryColumn<ManifestRow>[] = [
  ...itemColumns,
  {
    id: 'arrived',
    header: t('shipments.detail.columns.arrived'),
    accessorFn: (item) => item.arrivedNow,
    size: 180,
    cell: ({ row: { original } }) => (
      <span className="flex items-center gap-2">
        <Checkbox
          aria-label={t('shipments.detail.arrived')}
          checked={original.arrivedNow}
          onCheckedChange={(checked) => original.onArrived(checked === true)}
        />
        <Input
          aria-label={t('shipments.detail.columns.note')}
          value={original.noteNow}
          onChange={(e) => original.onNote(e.target.value)}
        />
      </span>
    ),
  },
]

export function ShipmentManifest({
  items,
  loading,
  receiving,
  arrived,
  lineNotes,
  onArrived,
  onNote,
}: {
  items: ShipmentItem[]
  loading: boolean
  receiving: boolean
  arrived: Record<string, boolean>
  lineNotes: Record<string, string>
  onArrived: (itemId: string, arrived: boolean) => void
  onNote: (itemId: string, note: string) => void
}) {
  // A lab's own registries are named as the lab names them.
  useRecordKindNames(notebookDataClient)

  return (
    <TableBox>
      <RegistryGrid
        label={t('shipments.detail.manifest')}
        rows={items.map((item) => ({
          ...item,
          arrivedNow: arrived[item.id] ?? true,
          noteNow: lineNotes[item.id] ?? '',
          onArrived: (next: boolean) => onArrived(item.id, next),
          onNote: (next: string) => onNote(item.id, next),
        }))}
        columns={receiving ? receiveColumns : readColumns}
        getRowId={(item) => item.id}
        isLoading={loading}
        selectable={false}
        sortable={false}
        stableWidths
        keepColumns={['arrived']}
        empty={t('shipments.form.emptyManifest')}
      />
    </TableBox>
  )
}
