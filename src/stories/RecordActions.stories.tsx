import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordActionsMenu } from '#/components/notebook/record-actions'
import type { RecordAction } from '#/components/notebook/record-actions'

const actions: RecordAction[] = [
  { id: 'open-review', label: 'Open review', icon: 'check', to: '/review/1' },
  { id: 'print', label: 'Print', icon: 'report', onSelect: () => undefined },
  {
    id: 'print-label',
    label: 'Print label',
    icon: 'tag',
    onSelect: () => undefined,
  },
  {
    id: 'export-evidence',
    label: 'Export evidence',
    icon: 'download',
    href: '/api/export/revision/1/package',
  },
]

const meta = {
  title: 'Notebook/Record actions menu',
  component: RecordActionsMenu,
  args: { actions },
} satisfies Meta<typeof RecordActionsMenu>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const NothingToOffer: Story = { args: { actions: [] } }
