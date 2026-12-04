import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  DataAccessButton,
  DataAccessPanel,
  PaneDataAccess,
} from '#/components/data-access/data-access-panel'
import { resolveDataAccessHandle } from '#/lib/data-access-handles'
import type { DataAccessHandle } from '#/lib/data-access-handles'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { screenQueryClient, screenRoutes } from './screen-stories'

function handleFor(href: string): DataAccessHandle {
  const handle = resolveDataAccessHandle(href)

  if (!handle) throw new Error(`No data access handle for ${href}`)

  return handle
}

const LIST = handleFor('/experiments')

const RECORD = handleFor('/experiments/EXP-2026-0042')

const client = screenQueryClient()

const meta = {
  title: 'Data access/Panel',
  component: DataAccessPanel,
  tags: ['autodocs'],
  parameters: {
    tanstack: {
      router: {
        route: screenRoutes('/', ['/settings/account/api']),
        path: '/',
      },
    },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: { handle: LIST },
} satisfies Meta<typeof DataAccessPanel>

export default meta

type Story = StoryObj<typeof meta>

function InPopover({ handle }: { handle: DataAccessHandle }) {
  return (
    <Popover open>
      <PopoverTrigger render={<span className="inline-block h-1 w-1" />} />
      <PopoverContent align="start">
        <DataAccessPanel handle={handle} />
      </PopoverContent>
    </Popover>
  )
}

export const List: Story = {
  render: (args) => <InPopover handle={args.handle} />,
}

export const Record: Story = {
  args: { handle: RECORD },
  render: (args) => <InPopover handle={args.handle} />,
}

export const Button: Story = {
  render: () => <DataAccessButton handle={RECORD} />,
}

export const ForPane: Story = {
  render: () => <PaneDataAccess href="/experiments/EXP-2026-0042" />,
}

export const ForPaneWithoutHandle: Story = {
  render: () => <PaneDataAccess href="/settings" />,
}
