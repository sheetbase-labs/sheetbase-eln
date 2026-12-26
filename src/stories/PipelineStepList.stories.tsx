import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { AddStepMenu } from '#/components/pipelines/step-list/add-step-menu'
import { NoCodeFormFields } from '#/components/pipelines/step-list/no-code-form'
import {
  BoardRail,
  BoardRailItem,
  BoardStatus,
} from '#/features/pipelines/board/board'
import { NO_CODE_KINDS } from '#/lib/pipelines/no-code/forms'
import type { NoCodeForm, NoCodeKind } from '#/lib/pipelines/no-code/forms'
import { defaultForm } from '#/lib/pipelines/no-code/summary'

const meta = {
  title: 'Pipelines/Step list',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-[760px] max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const Rail: Story = {
  render: () => (
    <BoardRail label="Steps">
      <BoardRailItem
        icon="database"
        kind="Data"
        summary="Plate readings"
        count="96"
        selected={false}
        label="Data"
        onSelect={() => {}}
      />
      <BoardRailItem
        icon="filter"
        kind="Filter rows"
        summary="Keep rows where od600 > 0.4"
        count="81"
        selected
        label="Step 1"
        onSelect={() => {}}
      />
      <BoardRailItem
        icon="check"
        kind="Check ranges"
        summary="Turbidity ≤ 50 NTU"
        count="3"
        countWarn
        selected={false}
        label="Step 2"
        onSelect={() => {}}
      />
      <BoardRailItem
        icon="user"
        kind="Ask a person"
        summary="Asks Alex Morgan"
        state={<BoardStatus tone="warn">Waiting</BoardStatus>}
        selected={false}
        label="Step 3"
        onSelect={() => {}}
      />
      <BoardRailItem
        icon="table"
        kind="Calculate"
        summary="Calculate step_yield_pct"
        bad
        selected={false}
        label="Step 4"
        onSelect={() => {}}
      />
    </BoardRail>
  ),
}

export const AddStep: Story = {
  render: () => <AddStepMenu count={3} onAdd={() => {}} />,
}

function FormStory({ kind }: { kind: NoCodeKind }) {
  const [form, setForm] = useState<NoCodeForm>(defaultForm(kind))

  return (
    <NoCodeFormFields
      kind={kind}
      form={form}
      onChange={setForm}
      columns={['sample', 'od600', 'turbidity', 'yield_pct']}
      inputs={[{ name: 'plates' }]}
      inputColumns={{ plates: ['well', 'plate'] }}
    />
  )
}

export const NoCodeForms: Story = {
  render: () => (
    <div className="flex flex-col gap-6">
      {NO_CODE_KINDS.map((kind) => (
        <FormStory key={kind} kind={kind} />
      ))}
    </div>
  ),
}
