import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PluginRemoteKeyDialog } from '#/components/settings/plugin-remote-key-dialog'

const meta = {
  title: 'Settings/Plugin signing key',
  component: PluginRemoteKeyDialog,
  tags: ['autodocs'],
  args: {
    remoteKey: {
      name: 'Structure tools',
      address: 'https://tools.example.org/sheetbase',
      secret: 'sbsk_example_key_for_the_story_only',
    },
    onClose: () => {},
  },
} satisfies Meta<typeof PluginRemoteKeyDialog>

export default meta

type Story = StoryObj<typeof meta>

export const ShownOnce: Story = {}
