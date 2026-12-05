import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { OfflineEditsProvider } from '#/components/offline/offline-edits'
import {
  OfflineStatusBanner,
  UnsyncedChangesSection,
} from '#/components/offline/offline-status'
import { EDITS, SCOPE, seededStore } from './offline-fixtures'

const meta = {
  title: 'Offline/Status',
  component: OfflineStatusBanner,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof OfflineStatusBanner>

export default meta

type Story = StoryObj<typeof meta>

export const OfflineWithDrafts: Story = {
  decorators: [
    (Story) => (
      <OfflineEditsProvider
        store={seededStore(EDITS.slice(0, 2))}
        scope={SCOPE}
      >
        <Story />
      </OfflineEditsProvider>
    ),
  ],
}

export const OfflineNothingWaiting: Story = {}

export const OfflineEditingOff: Story = {
  args: { offlineEditingAllowed: false },
}

export const InspectorSection: Story = {
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <OfflineEditsProvider store={seededStore()} scope={SCOPE}>
        <div className="w-80">
          <Story />
        </div>
      </OfflineEditsProvider>
    ),
  ],
  render: () => <UnsyncedChangesSection />,
}

export const InspectorSectionSilent: Story = {
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <OfflineEditsProvider store={seededStore([])} scope={SCOPE}>
        <div className="w-80 text-label text-fg-muted">
          <Story />
          (nothing rendered above this line)
        </div>
      </OfflineEditsProvider>
    ),
  ],
  render: () => <UnsyncedChangesSection />,
}
