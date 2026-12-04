import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RichTextEditor } from '#/components/notebook/rich-text-editor'
import { EMPTY_RICH_TEXT_PAYLOAD } from '#/lib/blocks/rich-text-data'
import type { RichTextPayload } from '#/lib/blocks/rich-text-data'

function payload(text: string): RichTextPayload {
  return {
    doc: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
  }
}

const blocksPayload: RichTextPayload = {
  doc: {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Method' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Cells were incubated at 37 °C for 24 hours, then harvested.',
          },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Prepare the plate' }],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Read at 600 nm' }],
              },
            ],
          },
        ],
      },
    ],
  },
}

const meta = {
  title: 'Notebook/Rich text editor',
  component: RichTextEditor,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[720px] max-w-full rounded-md border border-border p-3">
        <Story />
      </div>
    ),
  ],
  args: {
    payload: payload('Cells were incubated at 37 °C for 24 hours.'),
    onChange: () => {},
    onBlur: () => {},
  },
} satisfies Meta<typeof RichTextEditor>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: (args) => {
    const [value, setValue] = useState(args.payload)

    return (
      <RichTextEditor
        {...args}
        payload={value}
        onChange={setValue}
        onBlur={() => {}}
      />
    )
  },
}

export const StructuredContent: Story = {
  args: { payload: blocksPayload },
}

export const Empty: Story = {
  args: { payload: { ...EMPTY_RICH_TEXT_PAYLOAD } },
}

export const NoPlaceholder: Story = {
  args: {
    payload: payload('Continued from the block above.'),
    placeholder: undefined,
  },
}

export const SlashCommands: Story = {
  args: { onSlashCommand: () => {} },
}

export const HiddenNodes: Story = {
  args: { payload: blocksPayload, hiddenNodeIndexes: new Set([1, 2]) },
}

export const AutoFocus: Story = {
  args: { payload: payload(''), autoFocus: true },
}
