import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PluginInstallDialog } from '#/components/settings/plugin-install-dialog'

const meta = {
  title: 'Settings/Plugin add',
  component: PluginInstallDialog,
  tags: ['autodocs'],
  decorators: [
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
    open: true,
    onOpenChange: () => {},
    onInstalled: () => {},
  },
} satisfies Meta<typeof PluginInstallDialog>

export default meta

type Story = StoryObj<typeof meta>

export const ChooseAFile: Story = {}
