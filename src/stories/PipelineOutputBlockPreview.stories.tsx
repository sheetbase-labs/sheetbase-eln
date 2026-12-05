import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { PipelineOutputBlockPreview } from '#/components/notebook/pipeline-output-block-preview'

const RUN_ID = '0198d970-e266-4000-8000-000000000148'

function client() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, queryFn: () => new Promise(() => {}) },
    },
  })
}

const meta = {
  title: 'Notebook/Pipeline output preview',
  component: PipelineOutputBlockPreview,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider client={client()}>
        <div className="w-[720px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: {
    payload: {
      runId: RUN_ID,
      label: 'Plate read summary',
      datasetId: '0198d970-e266-4000-8000-0000000000d5',
      datasetVersionId: '0198d970-e266-4000-8000-0000000000v1'.replace(
        'v',
        'e',
      ),
    },
  },
} satisfies Meta<typeof PipelineOutputBlockPreview>

export default meta

type Story = StoryObj<typeof meta>

export const AttachedRun: Story = {}

export const NoRun: Story = {
  args: { payload: { label: 'Plate read summary' } },
}

export const WithoutDatasetVersion: Story = {
  args: {
    payload: {
      runId: RUN_ID,
      label: 'Plate read summary',
      datasetId: '0198d970-e266-4000-8000-0000000000d5',
    },
  },
}

export const UnlabelledRun: Story = {
  args: { payload: { runId: RUN_ID } },
}
