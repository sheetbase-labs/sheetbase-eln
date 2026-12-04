import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { FilterMenu } from '#/components/ui/filter-menu'

const KINDS = ['Experiment', 'Dataset', 'Sample', 'Instrument']

const STATUSES = [
  { value: 'ok', label: 'Valid' },
  { value: 'review', label: 'Needs review' },
  { value: 'bad', label: 'Failed' },
]

const meta = {
  title: 'UI/Filter menu',
  component: FilterMenu,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { label: 'Kind', options: KINDS, onChange: () => {} },
} satisfies Meta<typeof FilterMenu>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: { label: 'Kind', options: KINDS, onChange: () => {} },
}

export const Active: Story = {
  render: () => (
    <div className="flex gap-3">
      <FilterMenu
        label="Kind"
        value="Sample"
        options={KINDS}
        onChange={() => {}}
      />
      <FilterMenu
        label="Status"
        value="ok"
        options={STATUSES}
        onChange={() => {}}
      />
    </div>
  ),
}

export const LabelledOptions: Story = {
  render: () => {
    const [status, setStatus] = useState<string | undefined>('review')

    return (
      <FilterMenu
        label="Status"
        value={status}
        options={STATUSES}
        onChange={setStatus}
      />
    )
  },
}

export const LongList: Story = {
  args: {
    label: 'Instrument',
    options: Array.from({ length: 40 }, (_, i) => `AMB-25-${100 + i}`),
    onChange: () => {},
  },
}
