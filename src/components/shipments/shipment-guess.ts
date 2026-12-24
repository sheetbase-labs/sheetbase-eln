import type { QueryClient, QueryKey } from '@tanstack/react-query'

import { shipmentKeys } from '#/lib/shipments'
import type { ShipmentRow } from '#/lib/shipments'

// What each move does to a shipment row, mirroring api.mark_shipment_in_transit,
// api.receive_shipment and api.cancel_shipment. Drawn before the server
// answers on the list and the shipment page; the server's rows replace it.
export const shipmentGuess = {
  send: (row: ShipmentRow, today: string): ShipmentRow => ({
    ...row,
    status: 'in_transit',
    shipped_on: row.shipped_on ?? today,
  }),
  receive: (
    row: ShipmentRow,
    condition: string,
    now: string,
  ): ShipmentRow => ({
    ...row,
    status: 'received',
    received_at: now,
    condition_note: condition.trim() || null,
  }),
  cancel: (row: ShipmentRow, reason: string): ShipmentRow => ({
    ...row,
    status: 'cancelled',
    cancel_reason: reason.trim() || null,
  }),
}

type Saved = [QueryKey, unknown][]

// Draws the guess on every cached copy of one shipment and returns what was
// there, so a refused move can put it back.
export function drawShipmentGuess(
  queryClient: QueryClient,
  id: string,
  guess: (row: ShipmentRow) => ShipmentRow,
): Saved {
  const saved: Saved = []

  const lists = queryClient.getQueriesData<ShipmentRow[]>({
    queryKey: shipmentKeys.list,
  })

  for (const [key, rows] of lists) {
    if (!rows) continue

    saved.push([key, rows])
    queryClient.setQueryData(
      key,
      rows.map((row) => (row.id === id ? guess(row) : row)),
    )
  }

  const ones = queryClient.getQueriesData<ShipmentRow | null>({
    queryKey: ['shipments', 'one'],
  })

  for (const [key, row] of ones) {
    if (!row || row.id !== id) continue

    saved.push([key, row])

    queryClient.setQueryData(key, guess(row))
  }

  return saved
}

export function putShipmentsBack(queryClient: QueryClient, saved: Saved) {
  for (const [key, data] of saved) queryClient.setQueryData(key, data)
}
