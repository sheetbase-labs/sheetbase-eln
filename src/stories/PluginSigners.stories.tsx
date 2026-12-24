import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { fn } from 'storybook/test'

import { PluginSignerList } from '#/components/settings/plugin-signers-dialog'

const meta = {
  title: 'Settings/Plugin signers',
  component: PluginSignerList,
  tags: ['autodocs'],
  args: {
    onRemove: fn(),
    signers: [
      {
        keyId: '3f9a1c0be27d4a55',
        name: 'Sheetbase',
        source: 'app',
        addedAt: null,
      },
      {
        keyId: '91c0d2e4b7a6f318',
        name: 'Acme Labs',
        source: 'lab',
        addedAt: '2026-12-24T09:00:00Z',
      },
    ],
  },
} satisfies Meta<typeof PluginSignerList>

export default meta

type Story = StoryObj<typeof meta>

export const Signers: Story = {}

export const None: Story = { args: { signers: [] } }
