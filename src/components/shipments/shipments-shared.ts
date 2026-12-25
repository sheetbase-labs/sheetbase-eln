import { t } from '#/copy'
import type { ShipmentRow } from '#/lib/shipments'

export function shipmentStatusLabel(shipment: ShipmentRow): string {
  return shipment.status === 'received'
    ? t(`shipments.receivedWord.${shipment.direction}`)
    : t(`shipments.statuses.${shipment.status}`)
}

export function isLate(shipment: ShipmentRow, today: string): boolean {
  return (
    shipment.status === 'in_transit' &&
    shipment.expected_on !== null &&
    shipment.expected_on < today
  )
}

export function shipmentText(shipment: ShipmentRow): string {
  return [
    `SHP-${String(shipment.number).padStart(4, '0')}`,
    shipment.counterparty,
    shipment.carrier ?? '',
    shipment.tracking_reference ?? '',
  ]
    .join(' ')
    .toLowerCase()
}
