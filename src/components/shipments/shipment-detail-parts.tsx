import { RecordProperties } from '#/components/record-page/record-side-panel'
import { Checkbox } from '#/components/ui/checkbox'
import { Input } from '#/components/ui/input'
import { ObjectLink } from '#/components/ui/object-link'
import { Status } from '#/components/ui/status'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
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

function ShipmentItemRow({
  item,
  receiving,
  arrived,
  note,
  onArrived,
  onNote,
}: {
  item: ShipmentItem
  receiving: boolean
  arrived: boolean
  note: string
  onArrived: (arrived: boolean) => void
  onNote: (note: string) => void
}) {
  return (
    <TableRow>
      <TableCell>
        <span className="flex items-baseline gap-2">
          {item.identifier && item.record_id ? (
            <ObjectLink
              kind={linkKind(item.kind)}
              id={item.record_id}
              identifier={item.identifier}
            />
          ) : item.identifier ? (
            <span className="mono text-fg-muted">{item.identifier}</span>
          ) : null}
          <span className="truncate">{item.title}</span>
        </span>
      </TableCell>
      <TableCell className="text-fg-muted">
        {item.kind ? recordKindLabel(item.kind) : ''}
      </TableCell>
      <TableCell>
        {item.quantity != null
          ? `${Number(item.quantity)} ${item.unit ?? ''}`.trim()
          : ''}
      </TableCell>
      <TableCell className="text-fg-muted">{item.note ?? ''}</TableCell>
      <TableCell>
        {receiving ? (
          <span className="flex items-center gap-2">
            <Checkbox
              aria-label={t('shipments.detail.arrived')}
              checked={arrived}
              onCheckedChange={(checked) => onArrived(checked === true)}
            />
            <Input
              aria-label={t('shipments.detail.columns.note')}
              value={note}
              onChange={(e) => onNote(e.target.value)}
            />
          </span>
        ) : (
          <ReceivedStatus item={item} />
        )}
      </TableCell>
    </TableRow>
  )
}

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
      <Table aria-label={t('shipments.detail.manifest')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('shipments.detail.columns.item')}</TableHead>
            <TableHead>{t('shipments.detail.columns.kind')}</TableHead>
            <TableHead>{t('shipments.detail.columns.amount')}</TableHead>
            <TableHead>{t('shipments.detail.columns.note')}</TableHead>
            <TableHead>{t('shipments.detail.columns.arrived')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody
          loading={loading}
          empty={t('shipments.form.emptyManifest')}
          colSpan={5}
        >
          {items.map((item) => (
            <ShipmentItemRow
              key={item.id}
              item={item}
              receiving={receiving}
              arrived={arrived[item.id] ?? true}
              note={lineNotes[item.id] ?? ''}
              onArrived={(next) => onArrived(item.id, next)}
              onNote={(next) => onNote(item.id, next)}
            />
          ))}
        </TableBody>
      </Table>
    </TableBox>
  )
}
