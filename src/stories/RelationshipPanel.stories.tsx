import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PinnedRelationshipPanel } from '#/components/knowledge/relationship-panel'
import type { NotebookLink } from '#/lib/notebook-data'

const pinnedLinks: NotebookLink[] = [
  {
    id: 'pin-1',
    sourceRecordId: 'rec-1',
    targetRecordId: null,
    targetKind: 'sample',
    targetIdentifier: 'SMP-2',
    linkType: 'sample',
    createdAt: '2026-08-03T00:00:00Z',
    createdByUserId: 'user-1',
  },
  {
    id: 'pin-2',
    sourceRecordId: 'rec-1',
    targetRecordId: null,
    targetKind: 'dataset',
    targetIdentifier: 'DS-4',
    linkType: 'dataset',
    createdAt: '2026-08-04T00:00:00Z',
    createdByUserId: 'user-2',
  },
]

const meta = {
  title: 'Knowledge/Relationship panel',
  component: PinnedRelationshipPanel,
  tags: ['autodocs'],
  args: { links: pinnedLinks },
} satisfies Meta<typeof PinnedRelationshipPanel>

export default meta

type Story = StoryObj<typeof meta>

export const HistoricalSnapshot: Story = {}

export const None: Story = {
  args: { links: [] },
}
