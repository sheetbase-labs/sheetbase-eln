import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { BackgroundWork } from '#/components/background-tasks/background-work'
import { FailedTasksDialog } from '#/components/background-tasks/failed-tasks-dialog'
import { StopTaskDialog } from '#/components/background-tasks/stop-task-dialog'
import { ProgressRing } from '#/components/ui/progress-ring'
import { backgroundTaskKeys } from '#/lib/background-tasks/client'
import type { BackgroundTask } from '#/lib/background-tasks/client'
import type { DataClient } from '#/lib/data-client'

const queryClient = new QueryClient()

queryClient.setQueryData(backgroundTaskKeys.detail('task-3'), {
  ...taskFixture('task-3'),
  state: 'done',
  done: 58,
  total: 60,
  failed: 2,
  failures: [
    {
      recordId: 'r1',
      identifier: 'SMP-1042',
      recordKind: 'sample',
      category: 'stale_version',
      message: 'Changed since you started',
      canRetry: true,
    },
    {
      recordId: 'r2',
      identifier: 'SMP-1043',
      recordKind: 'sample',
      category: 'permission_denied',
      message: 'No access',
      canRetry: false,
    },
  ],
})

// SAFETY: stories never call the client; rows render from props.
const client = {} as DataClient

function taskFixture(id: string): BackgroundTask {
  return {
    id,
    kind: 'archive',
    subject: 'samples',
    state: 'running',
    params: {},
    total: 1000,
    done: 420,
    failed: 0,
    undoOfTaskId: null,
    undone: false,
    createdAt: '2026-09-25T08:40:00Z',
    finishedAt: null,
  }
}

const task = (overrides: Partial<BackgroundTask>): BackgroundTask => ({
  ...taskFixture('task-1'),
  ...overrides,
})

const meta = {
  title: 'Background work/Tray',
  component: BackgroundWork,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <QueryClientProvider client={queryClient}>
        <div className="w-96 rounded-md border border-border">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof BackgroundWork>

export default meta

type Story = StoryObj<typeof meta>

export const Running: Story = {
  args: { tasks: [task({})], client, startedAt: new Map() },
}

export const Finished: Story = {
  args: {
    tasks: [
      task({
        state: 'done',
        done: 1000,
        finishedAt: '2026-09-25T08:41:00Z',
      }),
      task({
        id: 'task-2',
        state: 'done',
        total: 60,
        done: 58,
        failed: 2,
        finishedAt: '2026-09-25T08:30:00Z',
      }),
    ],
    client,
    startedAt: new Map(),
  },
}

export const WithMoveIn: Story = {
  args: {
    tasks: [task({})],
    client,
    startedAt: new Map(),
    moves: [
      {
        id: 'move-1',
        source: 'Benchling',
        status: 'running',
        createdAt: '2026-09-25T08:30:00Z',
        startedAt: '2026-09-25T08:31:00Z',
        finishedAt: null,
        counts: [
          {
            kind: 'sample',
            total: 1200,
            done: 480,
            failed: 3,
            pending: 717,
            undone: 0,
            kept: 0,
          },
        ],
        failed: [],
        kept: 0,
        items: 1200,
        done: 480,
        failedCount: 3,
        undone: 0,
        leftOut: 0,
        alreadyIn: 0,
      },
    ],
  },
}

export const Empty: Story = {
  args: { tasks: [], client, startedAt: new Map() },
}

export const Ring: StoryObj = {
  render: () => (
    <span className="relative inline-flex size-8 items-center justify-center rounded-md border border-border">
      <ProgressRing />
    </span>
  ),
}

export const StopDialog: StoryObj = {
  render: () => (
    <StopTaskDialog
      task={task({})}
      onOpenChange={() => undefined}
      onStop={() => undefined}
      onStopAndUndo={() => undefined}
    />
  ),
}

export const FailedDialog: StoryObj = {
  render: () => (
    <FailedTasksDialog
      task={task({
        id: 'task-3',
        state: 'done',
        done: 58,
        total: 60,
        failed: 2,
      })}
      client={client}
      onOpenChange={() => undefined}
      onRetry={() => undefined}
    />
  ),
}
