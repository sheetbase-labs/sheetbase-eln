import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SaveAndAddButton } from '#/components/viz/save-and-add-button'

const meta = {
  title: 'Analysis/Save and add button',
  component: SaveAndAddButton,
  tags: ['autodocs'],
  args: {
    identifier: 'EXP-0121',
    ready: true,
    pending: false,
    onClick: () => undefined,
  },
} satisfies Meta<typeof SaveAndAddButton>

export default meta

type Story = StoryObj<typeof meta>

export const Ready: Story = {}

export const NotReady: Story = { args: { ready: false } }

export const Adding: Story = { args: { pending: true } }
