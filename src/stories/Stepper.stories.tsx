import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Stepper } from '#/components/ui/stepper'

const meta = {
  title: 'UI/Stepper',
  component: Stepper,
  tags: ['autodocs'],
  args: { steps: ['Upload', 'Map columns', 'Review and import'], current: 1 },
} satisfies Meta<typeof Stepper>

export default meta

type Story = StoryObj<typeof meta>

export const Set: Story = {}

export const InProgress: Story = { args: { current: 2 } }

export const OnTheLastStep: Story = { args: { current: 3 } }

export const Failed: Story = { args: { current: 2, failed: true } }
