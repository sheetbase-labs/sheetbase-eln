import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RelatedWorkBeyondLinks } from '#/components/related-work/related-work-beyond-links'
import { relatedWorkQueryKeys } from '#/lib/related-work'
import type { RelatedWorkItem } from '#/lib/related-work'

const ID = 'rec-1'

const items: RelatedWorkItem[] = [
  {
    kind: 'record',
    id: 'rec-2',
    recordKind: 'experiment',
    label: 'Virus stability at 25 °C',
    identifier: 'EXP-2026-0043',
    reason: 'Same project',
    destination: '/records/rec-2',
  },
]

function client() {
  const instance = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })

  instance.setQueryData(relatedWorkQueryKeys.related('record', ID), items)

  return instance
}

const meta = {
  title: 'Related work/Beyond links',
  component: RelatedWorkBeyondLinks,
  tags: ['autodocs'],
  args: { recordId: ID, kind: 'experiment' },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client()}>
        <div className="w-80">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof RelatedWorkBeyondLinks>

export default meta

type Story = StoryObj<typeof meta>

/** Related work that the full Links list does not already carry. */
export const Default: Story = {}
