import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { NotebookInspector } from '#/components/notebook/notebook-inspector'

const meta = {
  title: 'Notebook/Inspector',
  component: NotebookInspector,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="h-[520px] w-[320px] overflow-hidden rounded-lg border border-border">
        <Story />
      </div>
    ),
  ],
  args: {
    cell: {
      subject: 'Plate readings · row 6 · OD₆₀₀',
      value: { display: '0.34' },
      validation: {
        state: 'warning',
        headline: 'Above the expected range',
        detail: 'Expected 0.05 – 0.30 for this time point.',
        rule: 'OD range by time point',
      },
      provenance: {
        instrument: 'Plate reader 2',
        capturedAt: '29 Jul 2026, 09:41',
        enteredBy: 'Marco Silva',
      },
      column: {
        field: 'OD₆₀₀',
        type: 'Decimal',
        unit: 'AU',
        required: true,
        source: 'Bound to the plate-reader dataset',
      },
    },
    comments: (
      <p className="p-3 text-xs text-fg-muted">
        Block and row threads render here (CommentPanel / ThreadPanel).
      </p>
    ),
    history: (
      <p className="p-3 text-xs text-fg-muted">
        The record history renders here (NotebookHistoryPanel).
      </p>
    ),
    commentsCount: 3,
    historyCount: 12,
  },
} satisfies Meta<typeof NotebookInspector>

export default meta

type Story = StoryObj<typeof meta>

export const CellSelected: Story = {}

export const NoSelection: Story = { args: { cell: null } }

export const CommentsTab: Story = { args: { defaultTab: 'comments' } }

export const HistoryTab: Story = { args: { defaultTab: 'history' } }

export const NoCounts: Story = {
  args: { commentsCount: undefined, historyCount: undefined },
}

export const UnresolvedValue: Story = {
  args: {
    cell: {
      subject: 'Plate readings · row 9 · OD₆₀₀',
      value: { display: null, note: 'The instrument export was unreadable.' },
    },
  },
}

export const WithActions: Story = {
  args: { actions: <p className="text-xs text-fg-muted">Value actions</p> },
}
