import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  CancelShipmentDialog,
  ReceiveShipmentDialog,
  useShipmentMoves,
} from '#/components/shipments/shipment-action-dialogs'
import { ShipmentManifest } from '#/components/shipments/shipment-detail-parts'
import {
  EditShipmentDialog,
  NewShipmentDialog,
} from '#/components/shipments/shipment-dialogs'
import { ShipmentPage } from '#/components/shipments/shipment-page'
import { ShipmentsPage } from '#/components/shipments/shipments-page'
import { shipmentKeys } from '#/lib/shipments'
import type { ShipmentItem, ShipmentRow } from '#/lib/shipments'
import { screenQueryClient, screenRoutes, withApiReads } from './screen-stories'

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

const items: ShipmentItem[] = [
  {
    id: 'item-1',
    position: 1,
    record_id: 'rec-1',
    identifier: 'SMP-0001',
    title: 'Filtrate A-50',
    kind: 'sample',
    quantity: 2,
    unit: 'tubes',
    note: 'Keep frozen',
    received: null,
    received_note: null,
  },
]

function withShipment(Story: () => React.ReactElement) {
  return (
    <QueryClientProvider
      client={screenQueryClient({
        data: [
          { key: shipmentKeys.one('SHP-0001'), value: shipment },
          { key: shipmentKeys.items(shipment.id), value: items },
        ],
      })}
    >
      <Story />
    </QueryClientProvider>
  )
}

/** The shipment's own page, with an address, tabs and its manifest. */
export const OwnPage: Story = {
  decorators: [withShipment],
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: { route: screenRoutes('/', ['/shipments']), path: '/' },
    },
  },
  render: () => <ShipmentPage shipmentRef="SHP-0001" canWrite />,
}

export const Manifest: Story = {
  render: () => (
    <ShipmentManifest
      items={items}
      loading={false}
      receiving={false}
      arrived={{}}
      lineNotes={{}}
      onArrived={() => {}}
      onNote={() => {}}
    />
  ),
}

export const Edit: Story = {
  render: () => (
    <EditShipmentDialog
      shipment={shipment}
      items={items}
      open
      onOpenChange={() => {}}
    />
  ),
}

function ReceiveStory() {
  const moves = useShipmentMoves(shipment, () => {})

  return (
    <ReceiveShipmentDialog
      shipment={shipment}
      items={items}
      loading={false}
      open
      onOpenChange={() => {}}
      moves={moves}
    />
  )
}

function CancelStory() {
  const moves = useShipmentMoves(shipment, () => {})

  return (
    <CancelShipmentDialog
      shipment={shipment}
      open
      onOpenChange={() => {}}
      moves={moves}
    />
  )
}

export const Receive: Story = { render: () => <ReceiveStory /> }

export const Cancel: Story = { render: () => <CancelStory /> }
