import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ChangeCard } from '#/components/review/revision-diff-review'
import type { RevisionChange } from '#/lib/revision-diff'

function change(overrides: Partial<RevisionChange> = {}): RevisionChange {
  return {
    id: 'chg-1',
    area: 'text',
    kind: 'modified',
    identity: 'block-1',
    label: 'Method paragraph',
    path: ['blocks', 'block-1'],
    before: 'Cells were seeded at 2.0 × 10⁶ cells/mL.',
    after:
      'Cells were seeded at 2.0 × 10⁶ cells/mL and transfected at 1.0 µg DNA/mL.',
    ...overrides,
  }
}

const meta = {
  title: 'Review/Change card',
  component: ChangeCard,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[680px] max-w-full">
        <Story />
      </div>
    ),
  ],
  args: { change: change(), active: false },
} satisfies Meta<typeof ChangeCard>

export default meta

type Story = StoryObj<typeof meta>

export const Modified: Story = {}

export const Active: Story = { args: { active: true } }

export const Added: Story = {
  args: { change: change({ kind: 'added', after: 'Harvest at 72 h.' }) },
}

export const Removed: Story = {
  args: {
    change: change({
      kind: 'removed',
      label: 'Superseded note',
      before: 'Remove after review.',
    }),
  },
}

export const Moved: Story = {
  args: {
    change: change({
      kind: 'moved',
      area: 'blocks',
      label: 'Results block',
      beforeOrder: 1,
      afterOrder: 4,
    }),
  },
}

export const Units: Story = {
  args: {
    change: change({
      area: 'tables',
      label: 'Viability',
      before: 88.1,
      after: 91.4,
      beforeUnit: '%',
      afterUnit: '%',
    }),
  },
}

export const ClearedValue: Story = {
  args: { change: change({ before: 42.7, after: null }) },
}
