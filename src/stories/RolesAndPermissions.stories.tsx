import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RolesAndPermissions } from '#/components/settings/roles-and-permissions'
import { screenQueryClient } from './screen-stories'

const WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000w1'

const meta = {
  title: 'Settings/Roles and permissions',
  decorators: [
    (Story) => (
      <div className="w-[1300px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function provider(rows: Array<{ area: string; role: string; level: string }>) {
  const client = screenQueryClient({
    data: [{ key: ['settings-access', WORKSPACE_ID], value: rows }],
  })

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

export const Defaults: Story = {
  decorators: [provider([])],
  render: () => <RolesAndPermissions workspaceId={WORKSPACE_ID} canEdit />,
}

export const Narrowed: Story = {
  decorators: [
    provider([
      { area: 'work_samples', role: 'analyst', level: 'none' },
      { area: 'work_planning', role: 'reviewer', level: 'none' },
      { area: 'work_client_sharing', role: 'scientist', level: 'none' },
      { area: 'work_client_sharing', role: 'member', level: 'none' },
      { area: 'work_comments', role: 'viewer', level: 'manage' },
    ]),
  ],
  render: () => <RolesAndPermissions workspaceId={WORKSPACE_ID} canEdit />,
}

export const ReadOnly: Story = {
  decorators: [provider([])],
  render: () => (
    <RolesAndPermissions workspaceId={WORKSPACE_ID} canEdit={false} />
  ),
}
