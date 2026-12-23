import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

const meta = {
  title: 'UI/Card',
  component: Card,
  args: {
    children: (
      <>
        <SectionHeading level="group">Harvest timing</SectionHeading>
        <p className="m-0 text-body text-fg-muted">
          Compared at 48, 72 and 96 h.
        </p>
      </>
    ),
  },
} satisfies Meta<typeof Card>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Small: Story = { args: { padding: 'sm' } }

export const Muted: Story = { args: { tone: 'muted', padding: 'lg' } }
