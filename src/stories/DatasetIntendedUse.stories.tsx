import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { DatasetIntendedUse } from '#/components/datasets/dataset-intended-use'

const DATASET = '00000000-0000-4000-8000-0000000000d1'

function clientWith(use: string | null) {
  const client = new QueryClient()

  client.setQueryData(['ui-port', 'datasets', 'intended-use', DATASET], use)
  client.setDefaultOptions({ queries: { staleTime: Infinity } })

  return client
}

const meta = {
  title: 'Datasets/Intended use',
  component: DatasetIntendedUse,
  tags: ['autodocs'],
  args: { datasetId: DATASET, canChange: true },
  decorators: [
    (Story, context) => (
      <QueryClientProvider
        client={clientWith(
          context.name === 'Regulated' ? 'regulated_record' : null,
        )}
      >
        <div className="max-w-[560px] p-6">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof DatasetIntendedUse>

export default meta

type Story = StoryObj<typeof meta>

export const Exploratory: Story = {}

export const Regulated: Story = {}

export const ReadOnly: Story = { args: { canChange: false } }
