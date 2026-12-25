import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { StoredBlock } from '#/components/review/stored-block'

const meta = {
  title: 'Review/Stored block',
  component: StoredBlock,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="w-[680px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StoredBlock>

export default meta

type Story = StoryObj<typeof meta>

/** Text reads the way the notebook shows it. */
export const Text: Story = {
  args: {
    block: {
      id: 'block-1',
      type: 'rich_text',
      order: 0,
      payload: {
        doc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Cells were seeded at 2.0 × 10⁶ cells/mL.',
                },
              ],
            },
          ],
        },
      },
    },
  },
}

/** A block that needs live data to draw shows what was stored about it. */
export const File: Story = {
  args: {
    block: {
      id: 'block-2',
      type: 'file',
      order: 1,
      payload: {
        displayName: 'plate-4-od450.csv',
        mediaType: 'text/csv',
        byteSize: 18_420,
      },
    },
  },
}
