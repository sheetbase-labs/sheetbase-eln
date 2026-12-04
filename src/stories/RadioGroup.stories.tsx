import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Radio, RadioGroup } from '#/components/ui/radio-group'

const meta = {
  title: 'UI/Radio group',
  component: RadioGroup,
  tags: ['autodocs'],
} satisfies Meta<typeof RadioGroup>

export default meta

type Story = StoryObj<typeof meta>

const option = (value: string, text: string, disabled?: boolean) => (
  <label className="flex cursor-pointer items-center gap-2 text-body">
    <Radio value={value} disabled={disabled} />
    {text}
  </label>
)

export const Default: Story = {
  render: () => (
    <RadioGroup aria-label="Rounding">
      {option('none', 'No rounding')}
      {option('sig-figs', 'Significant figures')}
      {option('decimal', 'Decimal places')}
    </RadioGroup>
  ),
}

export const Selected: Story = {
  render: () => (
    <RadioGroup defaultValue="raw" aria-label="Value to plot">
      {option('raw', 'Raw reading')}
      {option('mean', 'Mean of replicates')}
      {option('fitted', 'Fitted curve')}
    </RadioGroup>
  ),
}

export const WithDisabledOption: Story = {
  render: () => (
    <RadioGroup defaultValue="4" aria-label="Replicates">
      {option('2', 'Two replicates')}
      {option('3', 'Three replicates')}
      {option('4', 'Four replicates (not licensed)')}
    </RadioGroup>
  ),
}
