import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ManageUnitTypes } from '#/components/settings/storage-unit-types-dialog'
import { SettingsHeader } from '#/components/settings/settings-page'
import { UnitsPanel } from '#/components/settings/units-panel'
import type { DataClient } from '#/lib/data-client'
import type { UnitTypeOption } from '#/lib/storage-locations'
import type { JsonValue } from '#/lib/workspace-admin'

const UNITS: Array<Record<string, JsonValue>> = [
  {
    id: 'u1',
    symbol: 'vial',
    aliases: ['vials'],
    dimension: 'count',
    factor: 1,
    divisor: 1,
  },
  {
    id: 'u2',
    symbol: 'box',
    aliases: [],
    dimension: 'count',
    factor: 24,
    divisor: 1,
  },
  {
    id: 'u3',
    symbol: 'pellet',
    aliases: ['cell pellet'],
    dimension: 'mass',
    factor: 0.05,
    divisor: 1,
  },
]

function asClient<Stub>(client: Stub): DataClient {
  // SAFETY: the stub answers every method the panels call, with canned rows.

  return client as DataClient
}

const client = (units: typeof UNITS) =>
  asClient({
    list: async () => units,
    insert: async () => ({}),
    rpc: async () => ({}),
    patch: async () => [],
    remove: async () => [],
    count: async () => 0,
  })

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})

const OPTIONS: UnitTypeOption[] = [
  { key: 'freezer', label: 'Freezer', id: null },
  { key: 'fridge', label: 'Fridge', id: null },
  { key: 'dewar', label: 'Dewar', id: null },
  { key: 'vapour-tank', label: 'Vapour tank', id: 't1' },
  { key: 'warm-room', label: 'Warm room', id: 't2' },
]

const meta = {
  title: 'Settings/Units',
  component: UnitsPanel,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider client={queryClient}>
        <div className="flex min-h-[520px] w-[1100px] flex-col border border-border bg-background">
          <SettingsHeader title="Units" border={false}>
            Add units the built-in table lacks, like a vial or a plate.
          </SettingsHeader>
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: { workspaceId: 'ws', canManage: true, client: client(UNITS) },
} satisfies Meta<typeof UnitsPanel>

export default meta

type Story = StoryObj<typeof meta>

export const WithUnits: Story = {}

export const Empty: Story = { args: { client: client([]) } }

export const ReadOnly: Story = { args: { canManage: false } }

export const StorageTypes: StoryObj<typeof ManageUnitTypes> = {
  render: () => (
    <QueryClientProvider client={queryClient}>
      <div className="p-6">
        <ManageUnitTypes
          workspaceId="ws"
          client={client([])}
          options={OPTIONS}
        />
      </div>
    </QueryClientProvider>
  ),
}
