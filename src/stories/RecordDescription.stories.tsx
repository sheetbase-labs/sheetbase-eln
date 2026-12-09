import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordDescription } from '#/components/record-description'
import { screenQueryClient } from './screen-stories'

const client = screenQueryClient()

const TEXT =
  'What question does this study answer?\n\n- Compare **three** buffers\n- Report stability at 4 weeks'

const meta = {
  title: 'Records/Record description',
  component: RecordDescription,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client}>
        <div className="w-[720px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: {
    value: TEXT,
    editable: true,
    save: async () => {},
  },
} satisfies Meta<typeof RecordDescription>

export default meta

type Story = StoryObj<typeof meta>

export const Written: Story = {}

export const Empty: Story = { args: { value: null } }

export const ReadOnly: Story = { args: { editable: false } }
