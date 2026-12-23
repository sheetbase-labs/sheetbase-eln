import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { DataCheckPanel } from '#/components/data-check/data-check-panel'
import { DescribeFieldDialog } from '#/components/data-check/describe-field-dialog'
import { UnitFromNameHint } from '#/components/data-check/unit-from-name-hint'
import type { DataClient } from '#/lib/data-client'

import { screenRoutes } from './screen-stories'

const finding = (
  id: string,
  check:
    'unit_in_name' | 'no_description' | 'text_should_link' | 'share_choices',
  label: string,
  suggestion: string,
) => ({
  key: `${check}:${id}`,
  check,
  subject_kind: 'model_field' as const,
  subject_id: id,
  model_key: 'compound',
  model_ref: 'compound',
  model_name: 'Compound',
  field_name: label.toLowerCase(),
  field_label: label,
  message: '',
  suggestion,
  known_unit: true,
  draft_version: null,
  goes_to_draft: true,
  field_type: check === 'share_choices' ? 'text' : 'decimal',
  dismissed: false,
})

const REPORT = {
  findings: [
    finding(
      '11111111-1111-4111-8111-111111111111',
      'unit_in_name',
      'IC50 (nM)',
      'nM',
    ),
    finding(
      '22222222-2222-4222-8222-222222222222',
      'no_description',
      'Target',
      'The target the compound was made for.',
    ),
    finding(
      '33333333-3333-4333-8333-333333333333',
      'share_choices',
      'Species',
      'species',
    ),
  ],
  open: 3,
  in_draft: 0,
  dismissed: 0,
  summary: {
    fields_checked: 6,
    numbers: 3,
    numbers_with_unit: 1,
    described: 2,
  },
}

// SAFETY: the panel only calls rpc on this client.
const client = {
  rpc: async () => REPORT,
  list: async () => [],
  count: async () => 0,
  insert: async () => ({}),
  patch: async () => [],
  remove: async () => [],
} as DataClient

const meta = {
  title: 'Data check/Panel',
  component: DataCheckPanel,
  tags: ['autodocs'],
  parameters: {
    tanstack: {
      router: { route: screenRoutes('/', ['/models/$modelId']), path: '/' },
    },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: { workspaceId: 'w', canManage: true, client },
} satisfies Meta<typeof DataCheckPanel>

export default meta

type Story = StoryObj<typeof meta>

export const Findings: Story = {}

export const ReadOnly: Story = { args: { canManage: false } }

export const Describe: Story = {
  render: () => (
    <DescribeFieldDialog
      finding={REPORT.findings[1]}
      busy={false}
      onClose={() => {}}
      onSave={() => {}}
    />
  ),
}

export const UnitHint: Story = {
  render: () => (
    <UnitFromNameHint
      label="IC50 (nM)"
      type="decimal"
      unit={null}
      onUse={() => {}}
    />
  ),
}
