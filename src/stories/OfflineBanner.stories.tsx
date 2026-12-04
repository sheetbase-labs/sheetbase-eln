import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  OfflineBanner,
  OfflineCapabilitiesNote,
} from '#/components/offline/offline-banner'

const meta = {
  title: 'Offline/Banner',
  component: OfflineBanner,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: {
    offline: true,
    lastSyncedAt: '2026-11-05T09:41:00.000Z',
    unsyncedCount: 2,
    onRetry: () => {},
  },
} satisfies Meta<typeof OfflineBanner>

export default meta

type Story = StoryObj<typeof meta>

export const Offline: Story = {}

export const NotSyncedYet: Story = {
  args: { lastSyncedAt: null, unsyncedCount: 0 },
}

export const Retrying: Story = { args: { retrying: true } }

export const OfflineEditingOff: Story = {
  args: { offlineEditingAllowed: false, unsyncedCount: 0 },
}

export const SilentWhenOnline: Story = { args: { offline: false } }

export const CapabilitiesNote: Story = {
  render: () => <OfflineCapabilitiesNote />,
}
