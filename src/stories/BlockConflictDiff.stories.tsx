import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { BlockConflictDiff } from '#/components/offline/block-conflict-diff'
import { richTextPayloadFromText } from '#/lib/offline/replay'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import type {
  OfflineBlockPayloadEdit,
  OfflineReplayPort,
} from '#/lib/offline/replay'
import { offlineEditSchema } from '#/lib/offline/store'

const storedEdit = offlineEditSchema.parse({
  id: 'e1',
  sequence: 1,
  kind: 'block_payload',
  blockId: 'b1',
  blockType: 'rich_text',
  payloadSchemaVersion: 1,
  expectedRevision: 3,
  createdAt: '2026-11-05T10:00:00.000Z',
  payload: richTextPayloadFromText(
    'Filtrate was sampled at 50, 100 and 150 L/m². Re-checked at the bench: turbidity stable.',
  ),
})

if (storedEdit.kind !== 'block_payload') {
  throw new Error('The conflict story needs a stored block payload edit.')
}

const edit: OfflineBlockPayloadEdit = storedEdit

const port = (saved: string | null): OfflineReplayPort => ({
  commit: async () => {},
  raiseCellConflict: async () => null,
  readServerBlockPayload: async () =>
    saved === null
      ? null
      : pipelineJsonObjectSchema.parse(richTextPayloadFromText(saved)),
})

const meta = {
  title: 'Offline/Block conflict diff',
  component: BlockConflictDiff,
  tags: ['autodocs'],
  args: { edit },
  decorators: [
    (Story) => (
      <div className="w-[560px] text-label">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof BlockConflictDiff>

export default meta

type Story = StoryObj<typeof meta>

export const Changed: Story = {
  args: {
    port: port(
      'Filtrate was sampled at 50, 100 and 150 L/m². Mei L. rechecked the titre.',
    ),
  },
}

export const SavedVersionUnavailable: Story = {
  args: { port: port(null) },
}
