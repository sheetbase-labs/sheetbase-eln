import { QueryClientProvider, QueryClient } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, screen, userEvent } from 'storybook/test'

import { WorkspaceGroups } from '#/components/settings/workspace-groups'
import type { WorkspaceGroup } from '#/lib/workspace-access'
import { withApiReads } from './screen-stories'

const WORKSPACE_ID = '0198d970-e266-4000-8000-0000000000w1'

const groups: WorkspaceGroup[] = [
  {
    id: '0198d970-e266-4000-8000-0000000a0001',
    name: 'QA reviewers',
    member_ids: ['user-2'],
  },
  {
    id: '0198d970-e266-4000-8000-0000000a0002',
    name: 'Stability team',
    member_ids: [],
  },
]

const people = [
  { id: 'user-1', name: 'Ada Scientist' },
  { id: 'user-2', name: 'Ravi QA' },
  { id: 'user-3', name: 'Mo Analyst' },
]

const meta = {
  title: 'Settings/Workspace groups',
  component: WorkspaceGroups,
  decorators: [
    withApiReads('error'),
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    workspaceId: WORKSPACE_ID,
    groups,
    people,
    onClose: () => {},
  },
} satisfies Meta<typeof WorkspaceGroups>

export default meta

type Story = StoryObj<typeof meta>

export const GroupWithMembers: Story = {}

export const EmptyGroup: Story = {
  args: {
    groups: [{ ...groups[0], name: 'Stability team', member_ids: [] }],
  },
}

export const NoGroupsYet: Story = {
  args: { groups: [] },
}

export const ConfirmRemoval: Story = {
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove group' }),
    )
    await expect(
      await screen.findByText(
        /Remove QA reviewers\? Every project grant naming this group will be revoked immediately\./,
      ),
    ).toBeInTheDocument()
    await expect(
      screen.getByRole('button', { name: 'Confirm removal' }),
    ).toBeInTheDocument()
  },
}
