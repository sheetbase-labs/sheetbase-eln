import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  UnsyncedChangesList,
  UnsyncedMark,
} from '#/components/offline/unsynced-changes'
import { EDITS } from './offline-fixtures'

const meta = {
  title: 'Offline/Unsynced changes',
  component: UnsyncedChangesList,
  tags: ['autodocs'],
  args: { edits: EDITS },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UnsyncedChangesList>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Empty: Story = { args: { edits: [] } }

export const CustomDescription: Story = {
  args: {
    edits: EDITS.slice(0, 2),
    describe: (edit) => ({
      at: edit.createdAt,
      title: edit.kind === 'cell' ? 'Edited Load (L/m²)' : 'Edited Method',
      detail: edit.kind === 'cell' ? 'Row 6 · 4.1' : 'Seeding density',
    }),
  },
}

export const Mark: Story = {
  render: () => <UnsyncedMark />,
}

export const MarkWithCustomLabel: Story = {
  render: () => <UnsyncedMark label="Waiting" detail="Kept on this device" />,
}
