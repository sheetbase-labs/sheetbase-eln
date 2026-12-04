import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ListLoadError } from '#/components/ui/list-load-error'

const meta = {
  title: 'UI/ListLoadError',
  component: ListLoadError,
  tags: ['autodocs'],
  args: { list: 'experiments', onRetry: () => undefined },
} satisfies Meta<typeof ListLoadError>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Retrying: Story = { args: { retrying: true } }
