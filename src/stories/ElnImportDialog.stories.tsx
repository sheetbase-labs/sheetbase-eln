import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { useState } from 'react'

import {
  ElnImportButton,
  ElnImportDialog,
} from '#/components/projects/eln-import-dialog'
import { screenQueryClient, screenRoutes } from './screen-stories'

const meta = {
  title: 'Projects/Import from another ELN',
  component: ElnImportDialog,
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
  args: { projectId: 'prj-1', open: false, onOpenChange: () => {} },
} satisfies Meta<typeof ElnImportDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Closed: Story = {
  render: (args) => <OpenFromButton projectId={args.projectId} />,
}

export const Open: Story = { args: { open: true } }

function OpenFromButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <ElnImportButton onOpen={() => setOpen(true)} />
      <ElnImportDialog
        projectId={projectId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}
