import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { BlockEditor } from '#/components/notebook/block-editor'
import { EMPTY_RICH_TEXT_PAYLOAD } from '#/lib/blocks/rich-text-data'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import type { SaveResult } from '#/components/notebook/use-autosave'
import type { NotebookBlock } from '#/lib/notebook-data'

function prose(text: string): NotebookBlock {
  return {
    id: '0198d970-e266-4000-8000-0000000000b1',
    recordId: '0198d970-e266-4000-8000-0000000000a1',
    type: 'rich_text',
    payload: {
      doc: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    },
    payloadSchemaVersion: 1,
    order: 0,
    version: 1,
  }
}

async function save(): Promise<SaveResult<NotebookBlock['payload']>> {
  return { ok: true }
}

const meta = {
  title: 'Notebook/Block editor',
  component: BlockEditor,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[720px] max-w-full rounded-md border border-border p-3">
        <Story />
      </div>
    ),
  ],
  args: { block: prose('Cells were incubated at 37 °C for 24 hours.'), save },
} satisfies Meta<typeof BlockEditor>

export default meta

type Story = StoryObj<typeof meta>

export const RichText: Story = {}

export const AutoFocus: Story = {
  args: { autoFocus: true, caretHint: 'start' },
}

export const EmptyBlock: Story = {
  args: {
    block: {
      ...prose(''),
      payload: pipelineJsonObjectSchema.parse({ ...EMPTY_RICH_TEXT_PAYLOAD }),
    },
  },
}

export const Offline: Story = { args: { offline: true } }

export const ReadOnly: Story = { args: { readOnly: true } }

export const SaveFails: Story = {
  args: {
    save: async () => ({
      ok: false,
      kind: 'transient',
      message: 'The save could not reach the server.',
    }),
  },
}
