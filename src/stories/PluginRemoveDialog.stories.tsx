import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PluginRemoveDialog } from '#/components/settings/plugin-remove-dialog'
import type { ExtensionWire } from '#/lib/extensions/client'

const install: ExtensionWire = {
  id: '0198d970-e266-4000-8000-0000000000c1',
  workspace_id: '0198d970-e266-4000-8000-0000000000c0',
  key: 'cell-count',
  name: 'Cell count',
  version: '1.2.0',
  source: 'package:acme.cell-count',
  manifest: {
    id: 'acme.cell-count',
    name: 'Cell count',
    version: '1.2.0',
    source: 'package:acme.cell-count',
    capabilities: [],
    scopes: [],
    contributions: {},
  },
  status: 'enabled',
  off_reason: null,
  credential_id: null,
  created_at: '2026-12-20T09:00:00Z',
  updated_at: '2026-12-20T09:00:00Z',
}

const meta = {
  title: 'Settings/Plugin remove',
  component: PluginRemoveDialog,
  tags: ['autodocs'],
  args: {
    removing: install,
    hasSetup: false,
    pending: false,
    onClose: () => {},
    onConfirm: () => {},
  },
} satisfies Meta<typeof PluginRemoveDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Plain: Story = {}

export const BroughtItsOwnSetup: Story = { args: { hasSetup: true } }
