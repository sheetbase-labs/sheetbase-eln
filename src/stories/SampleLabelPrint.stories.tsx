import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  PrintLabelButton,
  SampleLabelPrint,
} from '#/components/samples/sample-label-print'
import { screenQueryClient } from './screen-stories'

const LABEL = {
  identifier: 'SMP-2231',
  title: 'Harvest lot HL-0934',
  sampleType: 'Cell harvest',
  barcode: 'SMP-LVV-0020',
  customFields: { batch: 'HL-0934' },
  createdAt: '2026-09-20T00:00:00.000Z',
  properties: { holdCondition: '2–8 °C', holdUntil: '2026-10-04' },
}

const meta = {
  title: 'Samples/Label print',
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const PrintDocument: Story = {
  decorators: [
    (Story) => (
      <div className="w-[340px]">
        <style>{`[data-slot="sample-label-print"] { display: block !important; }`}</style>
        <Story />
      </div>
    ),
  ],
  render: () => <SampleLabelPrint record={LABEL} host="app.sheetbase.test" />,
}

export const PrintAction: Story = {
  decorators: [
    (Story) => (
      <QueryClientProvider client={screenQueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  render: () => (
    <PrintLabelButton
      record={{
        id: '0198d970-e266-4000-8000-0000000005a1',
        identifier: 'SMP-2231',
        metadataVersion: 3,
      }}
    />
  ),
}
