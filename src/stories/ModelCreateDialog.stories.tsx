import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ModelCreateDialog } from '#/components/models/model-create-dialog'

const meta = {
  title: 'Models/New model dialog',
  component: ModelCreateDialog,
  args: {
    open: true,
    onOpenChange: () => {},
    onCreate: () => {},
    creating: false,
    error: null,
  },
} satisfies Meta<typeof ModelCreateDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Creating: Story = {
  args: { creating: true },
}

export const KeyAlreadyExists: Story = {
  args: {
    error: 'A model with that key already exists in this workspace.',
  },
}

export const NotPermitted: Story = {
  args: {
    error: 'You don’t have permission to create models in this workspace.',
  },
}
