import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AccessBlockedSurface } from '#/components/shell/access-blocked'
import { screenRoutes } from './screen-stories'

const meta = {
  title: 'Shell/Access blocked',
  component: AccessBlockedSurface,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    tanstack: { router: { route: screenRoutes('/'), path: '/' } },
  },
  args: {
    user: { name: 'Dana Whitfield', email: 'dana@acme-bio.com' },
    suspendedWorkspace: { name: 'Acme Bio' },
    contacts: [
      { name: 'Priya Nair', email: 'priya@acme-bio.com', role: 'Owner' },
      { name: 'Tom Ellis', email: 'tom@acme-bio.com', role: 'Admin' },
    ],
    otherWorkspaces: [],
    onSwitch: async () => {},
    onSignOut: async () => {},
  },
} satisfies Meta<typeof AccessBlockedSurface>

export default meta

type Story = StoryObj<typeof meta>

export const Suspended: Story = {}

export const SuspendedNoContacts: Story = { args: { contacts: [] } }

export const OtherWorkspace: Story = {
  args: { otherWorkspaces: [{ id: 'w2', name: 'Acme Bio Pilot Plant' }] },
}

export const NoWorkspace: Story = {
  args: { suspendedWorkspace: null, contacts: [] },
}

export const SignOutFails: Story = {
  args: {
    onSignOut: async () => {
      throw new Error('sign out')
    },
  },
}
