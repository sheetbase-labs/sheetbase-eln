import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, userEvent, within } from 'storybook/test'

import { ChartConfigGroup } from '#/components/viz/chart-config-group'
import { Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'

const meta = {
  title: 'Visualization/Chart config group',
  component: ChartConfigGroup,
  tags: ['autodocs'],
  args: {
    title: 'Summarise',
    summary: 'Raw rows',
    children: (
      <Field label="Aggregation">
        <Select defaultValue="">
          <option value="">None (raw rows)</option>
          <option value="mean">Mean (by x)</option>
        </Select>
      </Field>
    ),
  },
  render: (args) => (
    <div className="w-72 p-3">
      <ChartConfigGroup {...args} />
    </div>
  ),
} satisfies Meta<typeof ChartConfigGroup>

export default meta

type Story = StoryObj<typeof meta>

export const Folded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await expect(canvas.queryByLabelText('Aggregation')).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: /Summarise/ }))
    await expect(canvas.getByLabelText('Aggregation')).toBeTruthy()
  },
}

export const Open: Story = {
  args: { defaultOpen: true, summary: 'Mean' },
}
