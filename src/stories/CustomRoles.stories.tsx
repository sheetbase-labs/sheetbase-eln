import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CustomRolesSection } from '#/components/settings/custom-roles'
import { RolesAndPermissions } from '#/components/settings/roles-and-permissions'
import type { CustomRole } from '#/lib/custom-roles'
import { screenQueryClient } from './screen-stories'

const WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000w1'

const ROLES: CustomRole[] = [
  {
    id: '11111111-2222-4333-8444-555555555551',
    name: 'Lab technician',
    description: 'Runs the instruments and records calibrations.',
    base_role: 'scientist',
  },
  {
    id: '11111111-2222-4333-8444-555555555552',
    name: 'QA reader',
    description: null,
    base_role: 'viewer',
  },
]

const meta = {
  title: 'Settings/Custom roles',
  decorators: [
    (Story) => {
      const client = screenQueryClient({
        data: [
          { key: ['custom-roles', WORKSPACE_ID], value: ROLES },
          { key: ['settings-access', WORKSPACE_ID], value: [] },
        ],
      })

      return (
        <QueryClientProvider client={client}>
          <div className="w-[1300px] max-w-full">
            <Story />
          </div>
        </QueryClientProvider>
      )
    },
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const Section: Story = {
  render: () => (
    <CustomRolesSection
      workspaceId={WORKSPACE_ID}
      canEdit
      onChanged={() => undefined}
    />
  ),
}

export const ReadOnly: Story = {
  render: () => (
    <CustomRolesSection
      workspaceId={WORKSPACE_ID}
      canEdit={false}
      onChanged={() => undefined}
    />
  ),
}

export const OnTheRolesPage: Story = {
  render: () => <RolesAndPermissions workspaceId={WORKSPACE_ID} canEdit />,
}
