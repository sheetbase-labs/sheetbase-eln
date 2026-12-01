import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { useState } from 'react'

import { LayoutSwitch } from '#/components/inventory/list-layout'
import type { ListLayout } from '#/components/inventory/list-layout'
import { RecordBoard } from '#/components/inventory/record-board'
import type { BoardCard } from '#/components/inventory/record-board'
import { MoveReasonDialog } from '#/components/record-page/move-reason-dialog'
import { recordWorkflowKeys } from '#/lib/record-workflows'
import type { RecordWorkflow } from '#/lib/record-workflows'
import { screenQueryClient, screenRoutes } from './screen-stories'

/**
 * A record list as a board: a column for each status of the kind's workflow,
 * grouped by category, with a card for each record. Dragging a card to another
 * column moves the record; every card also has a Move to menu for the keyboard
 * and the phone. A drop that would skip the review the workflow needs is
 * blocked where it landed, with the way forward. A story never reaches the
 * server, so a move here shows its failure.
 */
const status = (
  key: string,
  label: string,
  category: RecordWorkflow['statuses'][number]['category'],
  position: number,
  setBy: RecordWorkflow['statuses'][number]['setBy'] = null,
) => ({ key, label, category, position, isInitial: position === 0, setBy })

const WORKFLOW: RecordWorkflow = {
  id: 'w1',
  kind: 'experiment',
  source: 'kind',
  preset: 'reviewed',
  needsReview: true,
  needsSignature: false,
  reasonWhenBackwards: true,
  requiredFields: [],
  movedBy: 'editors',
  version: 1,
  canManage: false,
  statuses: [
    status('backlog', 'Backlog', 'not_started', 0),
    status('doing', 'Doing', 'active', 1),
    status('blocked', 'Blocked', 'active', 2),
    status('checking', 'Checking', 'in_review', 3, 'review'),
    status('shipped', 'Shipped', 'done', 4),
    status('dropped', 'Dropped', 'cancelled', 5),
  ],
}

const CARDS: BoardCard[] = [
  {
    id: 'e1',
    ref: 'EXP-0145',
    title: 'Harvest clarification: 50 L confirmation run',
    status: 'backlog',
    detail: 'AAV9 process transfer',
    person: { name: 'Gareth P.' },
  },
  {
    id: 'e2',
    ref: 'EXP-0141',
    title: 'TFF diafiltration, 6 DV',
    status: 'doing',
    detail: 'AAV9 process transfer',
    person: { name: 'Anika K.' },
  },
  {
    id: 'e3',
    ref: 'EXP-0139',
    title: 'Vessel 4 feed strategy B',
    status: 'doing',
    detail: 'Ambr 250 perfusion scale-down',
    person: { name: 'Rohan M.' },
  },
  {
    id: 'e4',
    ref: 'EXP-0131',
    title: 'Empty/full ratio by AUC',
    status: 'blocked',
    detail: 'AAV9 process transfer',
    person: { name: 'Jess S.' },
  },
  {
    id: 'e5',
    ref: 'EXP-0138',
    title: 'Depth filter screen',
    status: 'checking',
    detail: 'AAV9 process transfer',
    person: { name: 'Gareth P.' },
  },
  {
    id: 'e6',
    ref: 'EXP-0133',
    title: 'Benzonase dose, 25 U/mL',
    status: 'shipped',
    detail: 'AAV9 process transfer',
    person: { name: 'Anika K.' },
  },
  {
    id: 'e7',
    ref: 'EXP-0120',
    title: 'Signed and locked run',
    status: 'shipped',
    detail: 'LVV stability, 2–8 °C hold',
    locked: true,
  },
]

const client = screenQueryClient({
  data: [{ key: recordWorkflowKeys.kind('experiment'), value: WORKFLOW }],
})

const meta = {
  title: 'Lists/Record board',
  component: RecordBoard,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: { route: screenRoutes('/', []), path: '/' },
    },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    kind: 'experiment',
    cards: CARDS,
    canWrite: true,
    onSendForReview: () => undefined,
  },
} satisfies Meta<typeof RecordBoard>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

/** Someone who may only read sees the same board with nothing to pick up. */
export const ReadOnly: Story = {
  args: { canWrite: false },
}

/** The Table | Board switch every record list carries. */
export const ViewSwitch: Story = {
  render: function Switch() {
    const [layout, setLayout] = useState<ListLayout>('board')

    return (
      <div className="p-6">
        <LayoutSwitch value={layout} onChange={setLayout} />
      </div>
    )
  },
}

/** Moving a record back asks why, in the words the record's own status menu uses. */
export const AsksWhy: Story = {
  render: () => (
    <MoveReasonDialog
      statusLabel="Doing"
      busy={false}
      onCancel={() => undefined}
      onConfirm={() => undefined}
    />
  ),
}
