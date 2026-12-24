import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useShipmentMoves } from './shipment-action-dialogs'
import type { DataClient } from '#/lib/data-client'
import { shipmentKeys } from '#/lib/shipments'
import type { ShipmentRow } from '#/lib/shipments'

type Rpc = DataClient['rpc']

let answerRpc: Rpc = () => Promise.reject(new Error('no answer set'))

const refuse = () => Promise.reject(new Error('This test answers no read.'))

const client: DataClient = {
  list: refuse,
  count: refuse,
  insert: refuse,
  patch: refuse,
  remove: refuse,
  rpc: (name, args, options) => answerRpc(name, args, options),
}

const shipment: ShipmentRow = {
  id: 's1',
  number: 7,
  direction: 'outbound',
  status: 'draft',
  counterparty: 'Acme',
  carrier: null,
  tracking_reference: null,
  shipped_on: null,
  expected_on: null,
  received_at: null,
  condition_note: null,
  notes: null,
  cancel_reason: null,
  created_by: 'u1',
  created_at: '2026-12-01T00:00:00Z',
  project_id: null,
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function setup() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(shipmentKeys.list, [shipment])
  queryClient.setQueryData(shipmentKeys.one('SHP-0007'), shipment)

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  const onDone = vi.fn()
  const onFailed = vi.fn()

  const { result } = renderHook(
    () => useShipmentMoves(shipment, onDone, onFailed, client),
    { wrapper },
  )

  const statuses = () => [
    queryClient.getQueryData<ShipmentRow[]>(shipmentKeys.list)?.[0].status,
    queryClient.getQueryData<ShipmentRow>(shipmentKeys.one('SHP-0007'))
      ?.status,
  ]

  return { result, statuses, onDone, onFailed }
}

describe('useShipmentMoves', () => {
  it('shows a send on the list and the page before the server answers', async () => {
    let answer: () => void = () => {}

    answerRpc = () =>
      new Promise<never>((_resolve, reject) => {
        answer = () => reject(new Error('left unanswered'))
      })

    const { result, statuses, onDone } = setup()

    act(() => result.current.send.mutate())

    await waitFor(() =>
      expect(statuses()).toEqual(['in_transit', 'in_transit']),
    )

    expect(onDone).toHaveBeenCalled()

    answer()
  })

  it('puts the shipment back, says why and reopens the dialog when refused', async () => {
    answerRpc = () =>
      Promise.reject(new Error('a received shipment cannot be cancelled'))

    const { result, statuses, onFailed } = setup()

    act(() => result.current.cancel.mutate('wrong address'))

    await waitFor(() => expect(onFailed).toHaveBeenCalledWith('cancel'))
    expect(statuses()).toEqual(['draft', 'draft'])
  })
})
