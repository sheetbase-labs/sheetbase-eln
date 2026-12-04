import { QueryClientProvider, QueryClient } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, screen, userEvent } from 'storybook/test'

import { RegisterConnectorDialog } from '#/components/integrations/register-connector-dialog'
import { withApiReads } from './screen-stories'

const WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000w1'

const meta = {
  title: 'Integrations/Register connector',
  component: RegisterConnectorDialog,
  decorators: [
    withApiReads('error'),
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    workspaceId: WORKSPACE_ID,
    open: true,
    onOpenChange: () => {},
  },
} satisfies Meta<typeof RegisterConnectorDialog>

export default meta

type Story = StoryObj<typeof meta>

export const InstrumentType: Story = {}

export const StorageAdapter: Story = {
  play: async () => {
    await userEvent.selectOptions(
      await screen.findByLabelText('Type'),
      'storage',
    )
    await expect(
      await screen.findByLabelText('Source adapter'),
    ).toBeInTheDocument()
    await expect(
      screen.getByRole('option', { name: 'S3-compatible object storage' }),
    ).toBeInTheDocument()
  },
}

export const DatabaseAdapter: Story = {
  play: async () => {
    await userEvent.selectOptions(
      await screen.findByLabelText('Type'),
      'database',
    )
    await expect(
      await screen.findByRole('option', {
        name: 'External PostgreSQL (read-only)',
      }),
    ).toBeInTheDocument()
  },
}

export const FilledIn: Story = {
  play: async () => {
    await userEvent.type(
      await screen.findByLabelText(/Name/),
      'Plate reader bench 2',
    )
    await userEvent.type(screen.getByLabelText(/Key/), 'Plate Reader Bench 2')
    await expect(screen.getByLabelText(/Key/)).toHaveValue(
      'plate-reader-bench-2',
    )
    await expect(
      screen.getByRole('button', { name: 'Register connector' }),
    ).toBeEnabled()
  },
}

export const Closed: Story = { args: { open: false } }
