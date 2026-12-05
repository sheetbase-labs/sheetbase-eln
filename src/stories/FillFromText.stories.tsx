import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { FillFromText } from '#/components/assist/fill-from-text'
import { addedFillFields } from '#/lib/assist-fill-fields'
import { withPageAi } from './assist-fixtures'

const FIELDS = addedFillFields([
  { fieldName: 'supplier', label: 'Supplier', logicalType: 'text' },
  { fieldName: 'received', label: 'Received', logicalType: 'date' },
  { fieldName: 'purity', label: 'Purity (%)', logicalType: 'decimal' },
  { fieldName: 'notes', label: 'Notes', logicalType: 'rich_text' },
])

const meta = {
  title: 'Assistant/Fill from text',
  component: FillFromText,
  tags: ['autodocs'],
  args: { fields: FIELDS, onFill: () => {} },
  decorators: [
    withPageAi('live'),
    (Story) => (
      <div className="w-[460px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FillFromText>

export default meta

type Story = StoryObj<typeof meta>

export const Collapsed: Story = {}

export const SilentWithoutLiveModel: Story = {
  decorators: [withPageAi('off')],
  render: (args) => (
    <div className="text-label text-fg-muted">
      <FillFromText {...args} />
      (nothing renders while AI is off)
    </div>
  ),
}
