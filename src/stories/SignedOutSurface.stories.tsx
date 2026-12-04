import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SignedOutSurface } from '#/components/offline/signed-out-surface'

const meta = {
  title: 'Offline/Signed out surface',
  component: SignedOutSurface,
  tags: ['autodocs'],
  args: { retained: 0 },
  decorators: [
    (Story) => (
      <div className="w-[480px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SignedOutSurface>

export default meta

type Story = StoryObj<typeof meta>

export const PlainSignOut: Story = {}

export const EditsRetained: Story = { args: { retained: 3 } }
