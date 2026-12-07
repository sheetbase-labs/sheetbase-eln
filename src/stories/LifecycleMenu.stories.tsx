import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { LifecycleMenu } from '#/components/models/lifecycle-menu'

const meta = {
  title: 'Models/Lifecycle menu',
  component: LifecycleMenu,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="flex justify-end p-6">
        <Story />
      </div>
    ),
  ],
  args: {
    noun: 'measurement table',
    retired: false,
    consequence: 'It leaves new uploads. Data already in it stays.',
    onRetire: () => Promise.resolve(),
    onRestore: () => Promise.resolve(),
  },
} satisfies Meta<typeof LifecycleMenu>

export default meta

type Story = StoryObj<typeof meta>

export const Active: Story = {}

export const Retired: Story = { args: { retired: true } }

export const CannotRestore: Story = {
  args: { retired: false, onRestore: undefined },
}
