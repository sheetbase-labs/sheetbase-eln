import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SessionExpiredBanner } from '#/components/shell/session-expired-banner'

const meta = {
  title: 'Shell/Session expired banner',
  component: SessionExpiredBanner,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { expired: true, path: '/projects/p1/experiments' },
} satisfies Meta<typeof SessionExpiredBanner>

export default meta

type Story = StoryObj<typeof meta>

export const Expired: Story = {}

export const SilentWhileSignedIn: Story = { args: { expired: false } }
