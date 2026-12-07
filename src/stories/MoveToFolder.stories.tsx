import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { FiledItems } from '#/components/folders/filed-items'
import { MoveToFolderDialog } from '#/components/folders/move-to-folder-dialog'
import { folderItemKeys } from '#/lib/folder-items'
import { screenQueryClient, screenRoutes } from './screen-stories'

const meta = {
  title: 'Projects/Move to folder',
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: {
        route: screenRoutes('/projects/p1/files', [
          '/sheets/$sheetId',
          '/datasets/$datasetId',
          '/pipelines/$pipelineId',
        ]),
        path: '/projects/p1/files',
      },
    },
  },
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const folders = [
  { id: 'f1', projectId: 'p1', parentId: null, name: 'Plates' },
  { id: 'f2', projectId: 'p1', parentId: 'f1', name: 'Week 1' },
]

const client = screenQueryClient({
  data: [
    { key: folderItemKeys.folders('p1'), value: folders },
    {
      key: folderItemKeys.placement('dataset', 'd1'),
      value: 'f1',
    },
    {
      key: folderItemKeys.inFolders(['f1']),
      value: [{ kind: 'dataset', id: 'd1', folderId: 'f1' }],
    },
    {
      key: ['folder-items', 'names', 'dataset:d1'],
      value: {
        sheet: new Map(),
        dataset: new Map([['d1', 'ELISA plate 1']]),
        analysis: new Map(),
        pipeline: new Map(),
      },
    },
    { key: ['folder-items', 'project-sheets', 'p1'], value: [] },
    { key: ['folder-items', 'project-datasets', 'p1'], value: [] },
  ],
})

export const Dialog: Story = {
  render: () => (
    <QueryClientProvider client={client}>
      <MoveToFolderDialog
        open
        onOpenChange={() => {}}
        target={{
          kind: 'dataset',
          id: 'd1',
          name: 'ELISA plate 1',
          projectId: 'p1',
        }}
      />
    </QueryClientProvider>
  ),
}

export const InFolder: Story = {
  render: () => (
    <QueryClientProvider client={client}>
      <div className="p-6">
        <FiledItems projectId="p1" folderId="f1" folderIds={['f1']} canEdit />
      </div>
    </QueryClientProvider>
  ),
}
