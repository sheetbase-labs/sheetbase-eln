import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  OfficeEditButton,
  OfficeViewer,
} from '#/components/notebook/office-editor'

import { holdRead, screenQueryClient } from './screen-stories'

const STATUS_KEY = ['office-editor', 'status'] as const

const on = screenQueryClient({
  data: [
    { key: STATUS_KEY, value: { enabled: true } },
    { key: [...STATUS_KEY, 'live'], value: true },
  ],
})

holdRead(on, ['office-editor', 'view', 'file-1', 1])

const off = screenQueryClient({
  data: [{ key: STATUS_KEY, value: { enabled: false } }],
})

const meta = {
  title: 'Notebook/Office editor',
  component: OfficeEditButton,
  tags: ['autodocs'],
  args: { fileRecordId: 'file-1', fileName: 'protocol.docx' },
  decorators: [
    (Story, context) => {
      const client: ReturnType<typeof screenQueryClient> =
        context.parameters.client

      return (
        <QueryClientProvider client={client}>
          <div className="w-[640px] max-w-full">
            <Story />
          </div>
        </QueryClientProvider>
      )
    },
  ],
} satisfies Meta<typeof OfficeEditButton>

export default meta

type Story = StoryObj<typeof meta>

export const Enabled: Story = { parameters: { client: on } }

export const Disabled: Story = { parameters: { client: off } }

export const UnsupportedFile: Story = {
  parameters: { client: on },
  args: { fileName: 'scan.png' },
}

export const Viewer: Story = {
  parameters: { client: on },
  render: () => <OfficeViewer fileRecordId="file-1" version={1} />,
}
