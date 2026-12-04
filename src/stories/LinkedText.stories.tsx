import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { LinkedText } from '#/components/ui/linked-text'

const meta = {
  title: 'UI/LinkedText',
  component: LinkedText,
  tags: ['autodocs'],
  args: { text: 'Repeat of EXP-0142, see DS-0311 for the raw reads.' },
} satisfies Meta<typeof LinkedText>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const NoIdentifiers: Story = {
  args: { text: 'Left overnight at 4 °C.' },
}
