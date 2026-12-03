import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ProjectDescription } from '#/components/projects/project-description'
import { screenQueryClient, screenRoutes } from './screen-stories'

/**
 * What a project is for, at the top of its Overview, in the same editor as a
 * notebook entry. It is always editable for a person who can manage the
 * project, so there is no Edit link; anyone else reads it, and a project with
 * nothing written shows them nothing.
 */
const client = screenQueryClient()

const TEXT =
  'Take the AAV9 purification from bench to the 200 L suite.\n\n- Lock the **upstream** and **harvest** steps\n- Qualify three consecutive runs\n- Hand the process to the plant team'

const meta = {
  title: 'Projects/Project description',
  component: ProjectDescription,
  parameters: {
    layout: 'padded',
    tanstack: {
      router: {
        route: screenRoutes('/projects/$projectId', ['/records/$recordId']),
        path: '/projects/$projectId',
        params: { projectId: 'prj-1' },
      },
    },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client}>
        <div className="w-[720px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: {
    project: { id: 'prj-1', description: TEXT, archivedAt: null },
    canEdit: true,
  },
} satisfies Meta<typeof ProjectDescription>

export default meta

type Story = StoryObj<typeof meta>

/** Written, and editable in place. */
export const Written: Story = {}

/** Nothing written yet: the empty editor invites it. */
export const Empty: Story = {
  args: { project: { id: 'prj-1', description: null, archivedAt: null } },
}

/** A person who can only read it sees the text as a page. */
export const ReadOnly: Story = { args: { canEdit: false } }

/** An archived project is read, not edited, whoever the person is. */
export const Archived: Story = {
  args: {
    project: {
      id: 'prj-1',
      description: TEXT,
      archivedAt: '2026-11-01T09:00:00Z',
    },
  },
}
