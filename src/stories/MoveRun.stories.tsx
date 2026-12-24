import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { MoveRunPage } from '#/components/move-in/move-run-page'
import {
  DoneStats,
  FailureTable,
  KindProgress,
  RunActions,
  RunNotices,
  ShownOnRecords,
} from '#/components/move-in/move-run-parts'
import { moveQueryKeys } from '#/lib/move-in/client'
import type { LabMove } from '#/lib/move-in/client'
import { screenQueryClient, screenRoutes } from './screen-stories'

const MOVE_ID = '0198d970-e266-4000-8000-0000000000a1'

const count = (total: number, done: number, failed = 0) => ({
  total,
  done,
  failed,
  pending: total - done - failed,
  undone: 0,
  kept: 0,
})

const running: LabMove = {
  id: MOVE_ID,
  source: 'Old LIMS',
  status: 'running',
  createdAt: '2026-12-24T09:00:00Z',
  startedAt: '2026-12-24T09:01:00Z',
  finishedAt: null,
  counts: [
    { kind: 'people', ...count(12, 12) },
    { kind: 'storage', ...count(40, 40) },
    { kind: 'projects', ...count(6, 6) },
    { kind: 'samples', ...count(1049, 420, 2) },
  ],
  failed: [
    {
      kind: 'samples',
      key: 'samples:id:S-0193',
      row: 194,
      name: 'Serum 193',
      oldId: 'S-0193',
      fileId: 'samples',
      error: 'Box A1 position 12 is already taken.',
    },
    {
      kind: 'samples',
      key: 'samples:id:S-0408',
      row: 409,
      name: 'Serum 408',
      oldId: 'S-0408',
      fileId: 'samples',
      error: 'Made from S-0400, which did not come in.',
    },
  ],
  kept: 0,
  items: 1107,
  done: 478,
  failedCount: 2,
  undone: 0,
  leftOut: 3,
  alreadyIn: 0,
}

const done: LabMove = {
  ...running,
  status: 'done',
  finishedAt: '2026-12-24T09:04:00Z',
  counts: running.counts.map((c) => ({
    ...c,
    done: c.total - c.failed,
    pending: 0,
  })),
  done: 1105,
}

const undoing: LabMove = { ...done, status: 'undoing', undone: 600 }

const noop = () => {}

function withMove(move: LabMove) {
  const client = screenQueryClient({
    data: [{ key: moveQueryKeys.move(MOVE_ID), value: move }],
  })

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Story />
    </QueryClientProvider>
  )
}

const meta = {
  title: 'Settings/Move your lab in/Running',
  component: MoveRunPage,
  parameters: {
    layout: 'fullscreen',
    tanstack: {
      router: {
        route: screenRoutes('/settings/lab/move-in/$moveId', [
          '/settings/lab/move-in',
        ]),
        path: `/settings/lab/move-in/${MOVE_ID}`,
      },
    },
  },
  args: { moveId: MOVE_ID },
} satisfies Meta<typeof MoveRunPage>

export default meta

type Story = StoryObj<typeof meta>

export const Moving: Story = { decorators: [withMove(running)] }

export const Done: Story = { decorators: [withMove(done)] }

export const Undoing: Story = { decorators: [withMove(undoing)] }

export const Loading: Story = {
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient({ read: 'pending' })}>
        <Story />
      </QueryClientProvider>
    ),
  ],
}

export const Parts: Story = {
  decorators: [withMove(done)],
  render: () => (
    <div className="flex flex-col gap-6 p-6">
      <RunNotices move={done} unreachable={false} />
      <DoneStats move={done} />
      <KindProgress move={running} />
      <FailureTable move={done} onTryAgain={noop} />
      <ShownOnRecords
        move={done}
        example={{
          recordId: 'r1',
          recordKind: 'sample',
          identifier: 'SMP-4410',
          oldId: 'LG-00013',
          firstMadeOn: '2019-04-03',
          firstMadeBy: 'Jane Smith',
        }}
      />
      <RunActions move={running} onStop={noop} onResume={noop} onUndo={noop} />
    </div>
  ),
}
