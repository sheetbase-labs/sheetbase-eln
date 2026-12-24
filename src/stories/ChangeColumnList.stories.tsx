import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'
import { expect, screen } from 'storybook/test'

import { ChangeColumnListDialog } from '#/components/templates/change-column-list'
import { parseNotebookTemplateConfiguration } from '#/lib/notebook-template'
import type { NotebookTemplateVersion } from '#/lib/notebook-template-data'
import { parseSheetDefinitionConfiguration } from '#/lib/sheet-definition'
import type {
  SheetDefinition,
  SheetDefinitionVersion,
} from '#/lib/sheet-definition-data'
import { screenQueryClient, withApiReads } from './screen-stories'

const COLUMN = '0198d970-e266-4000-8000-000000000b01'
const PLACEMENT = '0198d970-e266-4000-8000-000000000b02'
const SHEET_VERSION = '0198d970-e266-4000-8000-000000000b03'
const DEFINITION = '0198d970-e266-4000-8000-000000000b04'

const options = [
  {
    id: '0198d970-e266-4000-8000-000000000b05',
    key: 'wild_type',
    label: 'Wild type',
    displayOrder: 1,
    lifecycle: 'active' as const,
  },
]

const configuration = parseSheetDefinitionConfiguration({
  columns: [
    {
      id: COLUMN,
      field: {
        key: 'strain',
        label: 'Strain',
        fieldId: COLUMN,
        category: { kind: 'embedded', options },
        nullable: true,
        quantity: null,
        lifecycle: 'active',
        validation: {},
        cardinality: 'one',
        computation: { mode: 'stored' },
        description: null,
        logicalType: 'category',
        defaultValue: null,
        relationship: null,
      },
      source: { kind: 'declared' },
    },
  ],
  joins: [],
  actions: [],
  bindings: [],
  parameters: [],
  rowIdentity: { kind: 'local', columnIds: [COLUMN] },
  calculations: [],
  presentation: {
    sorts: [],
    density: 'standard',
    filters: [],
    columnOrder: [COLUMN],
    columnWidths: {},
    hiddenColumnIds: [],
    frozenColumnCount: 1,
  },
  formatVersion: 1,
  writeBackRules: [],
})

const sheet: SheetDefinitionVersion = {
  id: SHEET_VERSION,
  definitionId: DEFINITION,
  version: 1,
  lifecycle: 'published',
  configuration,
  revision: 1,
  publishedAt: '2026-09-25T08:40:00Z',
  retiredAt: null,
}

const definition: SheetDefinition = {
  id: DEFINITION,
  workspaceId: '0198d970-e266-4000-8000-0000000000a1',
  key: 'animals',
  name: 'Animals',
  description: null,
  lifecycle: 'active',
  revision: 1,
}

const draft: NotebookTemplateVersion = {
  id: '0198d970-e266-4000-8000-000000000b06',
  templateId: '0198d970-e266-4000-8000-000000000b07',
  version: 2,
  lifecycle: 'draft',
  configuration: parseNotebookTemplateConfiguration({
    formatVersion: 1,
    parameters: [],
    placements: [
      {
        id: PLACEMENT,
        kind: 'sheet',
        order: 1,
        definitionVersionId: SHEET_VERSION,
        parameterMappings: [],
      },
    ],
  }),
  revision: 1,
  publishedAt: null,
  publishedByUserId: null,
  reason: null,
  signedByUserId: null,
  signedMeaning: null,
  signedAt: null,
  retiredAt: null,
}

const client = screenQueryClient()

const meta = {
  title: 'Templates/Change column list',
  component: ChangeColumnListDialog,
  decorators: [
    withApiReads('error'),
    (Story) => (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    templateVersion: draft,
    placementId: PLACEMENT,
    sectionName: 'Animals',
    sheet,
    definition,
    open: true,
    onOpenChange: () => undefined,
    columnId: COLUMN,
    columnLabel: 'Strain',
    listId: null,
    options,
  },
} satisfies Meta<typeof ChangeColumnListDialog>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  play: async () => {
    await expect(await screen.findByRole('dialog')).toBeInTheDocument()
  },
}
