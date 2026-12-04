import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Checkbox } from '#/components/ui/checkbox'

const meta = {
  title: 'UI/Checkbox',
  component: Checkbox,
  tags: ['autodocs'],
} satisfies Meta<typeof Checkbox>

export default meta

type Story = StoryObj<typeof meta>

const label = (text: string, control: React.ReactNode) => (
  <label className="flex cursor-pointer items-center gap-2 text-body">
    {control}
    {text}
  </label>
)

export const Default: Story = {
  render: () => label('Include archived samples', <Checkbox />),
}

export const Checked: Story = {
  render: () => label('Glucose', <Checkbox defaultChecked />),
}

export const Indeterminate: Story = {
  render: () => label('7 of 12 runs selected', <Checkbox indeterminate />),
}

export const IndeterminateDisabled: Story = {
  render: () =>
    label(
      '7 of 12 runs selected (locked)',
      <Checkbox indeterminate disabled />,
    ),
}

export const Disabled: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      {label('Pending review', <Checkbox disabled />)}
      {label('Locked after signature', <Checkbox defaultChecked disabled />)}
    </div>
  ),
}

export const Controlled: Story = {
  render: () => {
    const [checked, setChecked] = useState(true)

    return (
      <div className="flex flex-col gap-2">
        {label(
          'Pin this model version',
          <Checkbox checked={checked} onCheckedChange={setChecked} />,
        )}
        <p className="num text-label text-fg-muted" role="status">
          {checked ? 'Pinned' : 'Not pinned'}
        </p>
      </div>
    )
  },
}
