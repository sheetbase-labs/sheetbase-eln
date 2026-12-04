import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ImportProjectsDialog } from '#/components/projects/import-projects-dialog'
import { screenQueryClient } from './screen-stories'

const meta = {
  title: 'Projects/Import projects',
  component: ImportProjectsDialog,
  parameters: { layout: 'fullscreen' },
  args: {
    open: true,
    onOpenChange: () => {},
    clientOptions: [{ id: 'c1', label: 'CL-017 · AAV Partners' }],
    memberOptions: [{ id: 'u1', label: 'Ada S.' }],
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof ImportProjectsDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
