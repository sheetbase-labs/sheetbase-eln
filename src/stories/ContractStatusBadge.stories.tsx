import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ContractStatusBadge } from '#/components/contracts/contract-status'

const meta = {
  title: 'Contracts/ContractStatusBadge',
  component: ContractStatusBadge,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { status: 'pass' },
} satisfies Meta<typeof ContractStatusBadge>

export default meta

type Story = StoryObj<typeof meta>

export const Pass: Story = {}
export const Warning: Story = { args: { status: 'warning' } }
export const Fail: Story = { args: { status: 'fail' } }
export const NotChecked: Story = { args: { status: null } }
