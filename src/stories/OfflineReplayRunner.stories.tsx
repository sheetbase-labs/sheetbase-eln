import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { OfflineEditsProvider } from '#/components/offline/offline-edits'
import { OfflineReplayRunner } from '#/components/offline/offline-replay'
import {
  OfflineReplayOverlapError,
  OfflineReplayRefusedError,
} from '#/lib/offline/replay'
import type { OfflineReplayPort } from '#/lib/offline/replay'
import { EDITS, SCOPE, seededStore } from './offline-fixtures'

const live = {
  status: 'live',
  lastAppliedSeq: 1,
  workspaceId: null,
  lastResetReason: null,
} as const

const commitAll: OfflineReplayPort = {
  commit: async () => {},
  raiseCellConflict: async () => 'conflict-1',
}

const meta = {
  title: 'Offline/Replay runner',
  component: OfflineReplayRunner,
  tags: ['autodocs'],
  args: { scope: SCOPE, status: live, store: seededStore(), port: commitAll },
  decorators: [
    (Story, context) => (
      <OfflineEditsProvider store={context.args.store} scope={SCOPE}>
        <div className="w-[560px]">
          <Story />
        </div>
      </OfflineEditsProvider>
    ),
  ],
} satisfies Meta<typeof OfflineReplayRunner>

export default meta

type Story = StoryObj<typeof meta>

export const AllCommitted: Story = {}

export const ConflictAndHeld: Story = {
  args: {
    store: seededStore(),
    port: {
      commit: async (edit) => {
        if (edit.kind === 'cell') throw new OfflineReplayOverlapError()
      },
      raiseCellConflict: async () => 'conflict-1',
    },
  },
}

export const Refused: Story = {
  args: {
    store: seededStore(EDITS.filter((edit) => edit.kind !== 'cell')),
    port: {
      commit: async (edit) => {
        if (edit.kind === 'comment') {
          throw new OfflineReplayRefusedError(
            'You no longer have permission to comment on this sheet.',
          )
        }
      },
      raiseCellConflict: async () => null,
    },
  },
}
