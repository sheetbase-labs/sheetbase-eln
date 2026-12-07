import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { FieldChoicesEditor } from '#/components/models/field-choices-editor'
import type { ModelFieldDefinition } from '#/lib/model-fields'

const field: ModelFieldDefinition = {
  id: 'f1',
  modelKey: 'sample',
  fieldName: 'condition',
  label: 'Condition',
  description: null,
  displayOrder: 1,
  logicalType: 'category',
  nullable: true,
  defaultValue: undefined,
  unit: null,
  validation: {},
  lifecycle: 'active',
  options: [
    {
      id: 'o1',
      key: 'fresh',
      label: 'Fresh',
      displayOrder: 1,
      lifecycle: 'active',
    },
    {
      id: 'o2',
      key: 'frozen',
      label: 'Frozen',
      displayOrder: 2,
      lifecycle: 'active',
    },
    {
      id: 'o3',
      key: 'thawed',
      label: 'Thawed',
      displayOrder: 3,
      lifecycle: 'active',
    },
    {
      id: 'o4',
      key: 'old',
      label: 'Lyophilised',
      displayOrder: 4,
      lifecycle: 'retired',
    },
  ],
}

const meta = {
  title: 'Models/Field choices editor',
  component: FieldChoicesEditor,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <div className="w-[300px] p-6">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: { field, onChanged: () => Promise.resolve() },
} satisfies Meta<typeof FieldChoicesEditor>

export default meta

type Story = StoryObj<typeof meta>

export const WithRetiredChoice: Story = {}
