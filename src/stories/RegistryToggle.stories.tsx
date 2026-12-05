import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Toggle } from '#/components/reui/toggle'
import { Icon } from '#/components/icons'

const meta = {
  title: 'UI/Registry toggle',
  component: Toggle,
  tags: ['autodocs'],
  argTypes: {
    variant: { control: 'inline-radio', options: ['default', 'outline'] },
    size: { control: 'inline-radio', options: ['sm', 'default', 'lg'] },
  },
} satisfies Meta<typeof Toggle>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: { children: 'Bold' },
}

export const Pressed: Story = {
  args: { children: 'Bold', defaultPressed: true },
}

export const VariantsAndSizes: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      {(['sm', 'default', 'lg'] as const).map((size) => (
        <div key={size} className="flex items-center gap-2">
          <Toggle size={size}>Default</Toggle>
          <Toggle size={size} variant="outline">
            Outline
          </Toggle>
          <Toggle size={size} defaultPressed>
            Pressed
          </Toggle>
        </div>
      ))}
    </div>
  ),
}

export const WithIcon: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Toggle size="sm" aria-label="Bold">
        <Icon name="edit" size={14} />
      </Toggle>
      <Toggle size="sm" variant="outline" defaultPressed aria-label="Comment">
        <Icon name="comment" size={14} />
      </Toggle>
      <Toggle size="sm" disabled aria-label="Lock">
        <Icon name="lock" size={14} />
      </Toggle>
    </div>
  ),
}
