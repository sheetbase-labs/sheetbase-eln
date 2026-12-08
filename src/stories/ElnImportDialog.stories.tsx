import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ElnImportButton } from '#/components/projects/eln-import-dialog'
import { screenQueryClient, screenRoutes } from './screen-stories'

const meta = {
  title: 'Projects/Import from another ELN',
  component: ElnImportButton,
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
      <QueryClientProvider client={screenQueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: { projectId: 'prj-1' },
} satisfies Meta<typeof ElnImportButton>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
