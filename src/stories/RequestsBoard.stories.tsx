import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RequestsBoard } from '#/components/requests/requests-board'
import type { RequestRow } from '#/lib/requests'
import { screenQueryClient, screenRoutes } from './screen-stories'

/**
 * Requests as a board: a column for each stage of a request, grouped by what it
 * means (not started, active, done, cancelled). Moving a card is the handler's
 * decision on the request, so a completed or declined request stays where it is
 * and a decline asks for the note the asker is given.
 */
const request = (
  id: string,
  title: string,
  status: RequestRow['status'],
  kind = 'assay_request',
): RequestRow => ({
  id,
  identifier: id.toUpperCase(),
  title,
  kind,
  status,
  custom_fields: null,
  created_at: '2026-11-30T09:00:00Z',
  created_by_user_id: 'user-1',
  project_id: null,
  note: null,
  decided_by: null,
  decided_at: null,
  decision_note: null,
})

const ROWS = [
  request('asr-12', 'Full/empty ratio on harvest lot HL-0934', 'requested'),
  request('asr-13', 'Titre for the weekend run', 'requested'),
  request('asr-11', 'Potency on the reference standard', 'accepted'),
  request('ord-4', 'Extra HEK293 vials', 'requested', 'order'),
  request('asr-9', 'Residual DNA, lot 0922', 'completed'),
  request('asr-8', 'Endotoxin screen', 'declined'),
]

const FORMS = new Map([
  ['assay_request', { name: 'Assay request' }],
  ['order', { name: 'Order' }],
])

const meta = {
  title: 'Requests/Requests board',
  component: RequestsBoard,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: { route: screenRoutes('/', []), path: '/' },
    },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient({ data: [] })}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    rows: ROWS,
    formNames: FORMS,
    askerNames: new Map([['user-1', 'Ada Okafor']]),
    handled: new Set(['assay_request']),
    isLoading: false,
  },
} satisfies Meta<typeof RequestsBoard>

export default meta

type Story = StoryObj<typeof meta>

/** A handler of Assay requests can move those; the order is not theirs to decide. */
export const Default: Story = {}

/** Someone who handles no form sees where each request stands and nothing to pick up. */
export const ReadOnly: Story = {
  args: { handled: new Set() },
}
