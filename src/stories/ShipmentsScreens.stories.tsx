import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  NewShipmentDialog,
  ShipmentDialog,
} from '#/components/shipments/shipment-dialogs'
import { ShipmentsPage } from '#/components/shipments/shipments-page'
import { shipmentKeys } from '#/lib/shipments'
import type { ShipmentRow } from '#/lib/shipments'
import { screenQueryClient, withApiReads } from './screen-stories'

const shipment: ShipmentRow = {
  id: 'ship-1',
  number: 1,
  direction: 'inbound',
  status: 'in_transit',
  counterparty: 'Partner Lab Ltd',
  carrier: 'DHL',
  tracking_reference: 'JD0123',
  shipped_on: '2026-11-03',
  expected_on: '2026-11-06',
  received_at: null,
  condition_note: null,
  notes: 'Keep on dry ice',
  cancel_reason: null,
  created_by: 'user-1',
  created_at: '2026-11-03T09:00:00Z',
  project_id: null,
}

const meta = {
  title: 'Shipments/Shipments',
  component: ShipmentsPage,
  decorators: [
    withApiReads('pending'),
    (Story) => (
      <QueryClientProvider
        client={screenQueryClient({
          data: [
            { key: shipmentKeys.list, value: [shipment] },
            { key: shipmentKeys.counts, value: {} },
          ],
        })}
      >
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: { canWrite: true },
} satisfies Meta<typeof ShipmentsPage>

export default meta

type Story = StoryObj<typeof meta>

export const Page: Story = {}

export const New: Story = {
  render: () => <NewShipmentDialog open onOpenChange={() => {}} />,
}

export const Open: Story = {
  render: () => (
    <ShipmentDialog shipment={shipment} canWrite onClose={() => {}} />
  ),
}
