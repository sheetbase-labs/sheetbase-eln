import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordLinksSection } from '#/components/knowledge/record-links-section'
import type { NotebookLink } from '#/lib/notebook-data'

const pinnedLinks: NotebookLink[] = [
  {
    id: 'pin-1',
    sourceRecordId: 'rec-1',
    targetRecordId: null,
    targetKind: 'sample',
    targetIdentifier: 'SMP-2',
    linkType: 'sample',
    createdAt: '2026-08-03T00:00:00Z',
    createdByUserId: 'user-1',
  },
]

const meta = {
  title: 'Knowledge/Links section',
  component: RecordLinksSection,
  tags: ['autodocs'],
  args: {
    recordId: 'rec-1',
    sourceModelKey: 'experiment',
    isHistorical: true,
    pinnedLinks,
    adder: null,
  },
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <div className="w-80">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof RecordLinksSection>

export default meta

type Story = StoryObj<typeof meta>

/** A historical revision shows the links as they were then. */
export const Historical: Story = {}

export const HistoricalWithNone: Story = { args: { pinnedLinks: [] } }
