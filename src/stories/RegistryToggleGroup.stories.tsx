import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ToggleGroup, ToggleGroupItem } from '#/components/reui/toggle-group'

const meta = {
  title: 'UI/Registry toggle group',
  component: ToggleGroup,
  tags: ['autodocs'],
  args: { type: 'single' },
} satisfies Meta<typeof ToggleGroup>

export default meta

type Story = StoryObj<typeof meta>

const KINDS = ['Experiment', 'Dataset', 'Sample', 'Instrument']

export const Single: Story = {
  render: () => (
    <ToggleGroup type="single" defaultValue="dataset" aria-label="Kind">
      {KINDS.map((kind) => (
        <ToggleGroupItem key={kind} value={kind} className="text-label">
          {kind}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  ),
}

export const Multiple: Story = {
  render: () => (
    <ToggleGroup
      type="multiple"
      defaultValue={['ok', 'warn']}
      aria-label="Status"
    >
      {['ok', 'review', 'warn', 'bad'].map((tone) => (
        <ToggleGroupItem
          key={tone}
          value={tone}
          size="sm"
          className="text-label"
        >
          {tone}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  ),
}

export const OutlineAndSizes: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      {(['sm', 'default', 'lg'] as const).map((size) => (
        <ToggleGroup
          key={size}
          type="single"
          variant="outline"
          size={size}
          defaultValue="b"
          aria-label={`Segmented control, ${size}`}
        >
          <ToggleGroupItem value="a">Left</ToggleGroupItem>
          <ToggleGroupItem value="b">Middle</ToggleGroupItem>
          <ToggleGroupItem value="c">Right</ToggleGroupItem>
        </ToggleGroup>
      ))}
    </div>
  ),
}

export const Disabled: Story = {
  render: () => (
    <ToggleGroup type="multiple" disabled aria-label="Status">
      {['ok', 'review'].map((tone) => (
        <ToggleGroupItem key={tone} value={tone} className="text-label">
          {tone}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  ),
}
