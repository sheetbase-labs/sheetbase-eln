import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { StepMark } from '#/components/notebook/step-mark'

const meta = {
  title: 'Notebook/Step mark',
  component: StepMark,
  tags: ['autodocs'],
  args: { number: 1, done: false, label: 'Step 1 is not done' },
} satisfies Meta<typeof StepMark>

export default meta

type Story = StoryObj<typeof meta>

export const NotDone: Story = {}

export const Next: Story = {
  args: { number: 2, current: true, label: 'Step 2 is next' },
}

export const Done: Story = {
  args: { number: 3, done: true, label: 'Step 3 is done' },
}
