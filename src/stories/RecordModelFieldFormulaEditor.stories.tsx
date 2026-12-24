import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { RecordModelFieldFormulaEditor } from '#/components/models/record-model-field-formula-editor'
import type { ModelMetadataPatch } from '#/lib/model-fields'
import type { RecordModelVersionDefinition } from '#/lib/record-model-versions'

type VersionField = RecordModelVersionDefinition['fields'][number]

const base: VersionField = {
  id: '00000000-0000-4000-8000-0000000000a1',
  field_name: 'cells',
  label: 'Cells',
  logical_type: 'decimal',
  nullable: true,
  display_order: 0,
  lifecycle: 'active',
  validation: {},
  cardinality: 'one',
}

const wells: VersionField = {
  ...base,
  id: '00000000-0000-4000-8000-0000000000a2',
  field_name: 'wells',
  label: 'Wells',
}

function Editor({ formula }: { formula: string | null }) {
  const [field, setField] = useState<VersionField>({
    ...base,
    id: '00000000-0000-4000-8000-0000000000a3',
    field_name: 'per_well',
    label: 'Per well',
    validation: formula === null ? {} : { formula },
  })

  function change(patch: ModelMetadataPatch<VersionField>) {
    setField((current) => ({ ...current, ...patch }))
  }

  return (
    <div className="w-[560px] max-w-full">
      <RecordModelFieldFormulaEditor
        field={field}
        siblings={[base, wells, field]}
        onChange={change}
      />
    </div>
  )
}

const meta = { title: 'Models/Formula field editor' } satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const NotCalculated: Story = { render: () => <Editor formula={null} /> }

export const Calculated: Story = {
  render: () => <Editor formula="=[cells]/[wells]" />,
}

export const UnknownField: Story = {
  render: () => <Editor formula="=[cells]/[plates]" />,
}
