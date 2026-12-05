import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { CitationList } from '#/components/viz/citation-list'
import type { AnalysisViewCitation } from '#/lib/analysis-studio-data'

function citation(
  overrides: Partial<AnalysisViewCitation> = {},
): AnalysisViewCitation {
  return {
    linkId: 'link-1',
    sourceRecordId: 'record-1',
    identifier: 'EXP-2026-0042',
    title: 'Virus stability at 4 °C',
    recordStatus: 'in_progress',
    linkedAt: '2026-10-02T09:15:00Z',
    locked: false,
    lockedAt: null,
    signed: false,
    signedAt: null,
    signerUserId: null,
    ...overrides,
  }
}

const citations: AnalysisViewCitation[] = [
  citation(),
  citation({
    linkId: 'link-2',
    sourceRecordId: 'record-2',
    identifier: 'EXP-2026-0051',
    title: 'Hold time confirmation',
    signed: true,
    signedAt: '2026-10-04T16:20:00Z',
    signerUserId: 'user-2',
  }),
  citation({
    linkId: 'link-3',
    sourceRecordId: 'record-3',
    identifier: 'EXP-2026-0055',
    title: 'Forced degradation screen',
    locked: true,
    lockedAt: '2026-10-05T08:05:00Z',
  }),
]

const meta = {
  title: 'Visualization/Citation list',
  component: CitationList,
  tags: ['autodocs'],
  parameters: {
    tanstack: {
      router: {
        route: { path: '/records/$recordId' },
        path: '/records/$recordId',
        params: { recordId: 'record-1' },
      },
    },
  },
  args: { citations },
} satisfies Meta<typeof CitationList>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Loading: Story = { args: { loading: true } }

export const ReadError: Story = {
  args: { error: 'The citation read model is unavailable.' },
}

export const Empty: Story = {
  args: {
    citations: [],
    emptyBody: 'No notebook block cites this analysis yet.',
  },
}

export const LongTitles: Story = {
  args: {
    citations: [
      citation({
        title:
          'Long-term stability of the lentiviral vector batch at 4 °C, 25 °C and −80 °C including the full assay panel',
      }),
    ],
  },
}
