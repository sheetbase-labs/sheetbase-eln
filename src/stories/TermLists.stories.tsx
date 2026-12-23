import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { SharedListWorkspace } from '#/components/models/shared-list-workspace'
import { SharedListSelect } from '#/components/models/shared-list-select'
import { RecordModelChoices } from '#/components/models/record-model-choices'
import { SettingsHeader } from '#/components/settings/settings-page'
import { ListForm, TermForm } from '#/components/settings/term-list-forms'
import { TermListsPanel } from '#/components/settings/term-lists-panel'
import type { DataClient } from '#/lib/data-client'
import type { SharedTermList } from '#/lib/term-lists'
import type { RecordModelVersionDefinition } from '#/lib/record-model-versions'

type VersionField = RecordModelVersionDefinition['fields'][number]

const LISTS: SharedTermList[] = [
  {
    id: 'l1',
    key: 'species',
    label: 'Species',
    description: 'What an animal or cell line comes from.',
    lifecycle: 'active',
    terms: [
      {
        id: 't1',
        key: 'human',
        label: 'Human',
        description: null,
        lifecycle: 'active',
        ontology: 'ncbitaxon',
        shortForm: 'NCBITaxon_9606',
        iri: 'http://purl.obolibrary.org/obo/NCBITaxon_9606',
        ontologyLabel: 'Homo sapiens',
      },
      {
        id: 't2',
        key: 'mouse',
        label: 'Mouse',
        description: null,
        lifecycle: 'active',
        ontology: 'ncbitaxon',
        shortForm: 'NCBITaxon_10090',
        iri: 'http://purl.obolibrary.org/obo/NCBITaxon_10090',
        ontologyLabel: 'Mus musculus',
      },
      {
        id: 't3',
        key: 'rat',
        label: 'Rat',
        description: null,
        lifecycle: 'retired',
        ontology: null,
        shortForm: null,
        iri: null,
        ontologyLabel: null,
      },
    ],
  },
  {
    id: 'l2',
    key: 'tissue',
    label: 'Tissue',
    description: null,
    lifecycle: 'active',
    terms: [],
  },
]

function asClient<Stub>(stub: Stub): DataClient {
  // SAFETY: the stub answers the calls these components make with canned rows.
  return stub as DataClient
}

function clientWith(lists: unknown[]): DataClient {
  return asClient({ list: async () => [], rpc: async () => lists })
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})

const meta = {
  title: 'Settings/Term lists',
  component: TermListsPanel,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider client={queryClient}>
        <div className="flex min-h-[520px] w-[1100px] flex-col border border-border bg-background">
          <SettingsHeader title="Term lists" border={false}>
            Choices your whole lab shares.
          </SettingsHeader>
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: { workspaceId: 'ws', canManage: true, client: clientWith(LISTS) },
} satisfies Meta<typeof TermListsPanel>

export default meta

type Story = StoryObj<typeof meta>

export const WithLists: Story = {}

export const Empty: Story = { args: { client: clientWith([]) } }

export const ReadOnly: Story = { args: { canManage: false } }

const FIELD: VersionField = {
  id: 'f1',
  field_name: 'species',
  label: 'Species',
  logical_type: 'category',
  nullable: true,
  display_order: 1,
  lifecycle: 'active',
  default_value: null,
  validation: {},
  cardinality: 'one',
  options: [
    {
      id: 'o1',
      key: 'human',
      label: 'Human',
      displayOrder: 1,
      lifecycle: 'active',
    },
  ],
}

function ChoicesDemo({ initial }: { initial: VersionField }) {
  const [field, setField] = useState(initial)

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex w-[340px] flex-col gap-3 p-4">
        <RecordModelChoices
          field={field}
          workspaceId="ws"
          published
          client={clientWith(LISTS)}
          onPatch={(patch) => setField({ ...field, ...patch })}
          onChoices={() => undefined}
        />
      </div>
    </QueryClientProvider>
  )
}

export const FieldWithOwnChoices: StoryObj = {
  render: () => <ChoicesDemo initial={FIELD} />,
}

export const FieldOnSharedList: StoryObj = {
  render: () => (
    <ChoicesDemo
      initial={{
        ...FIELD,
        category_source: { kind: 'vocabulary', vocabularyId: 'l1' },
      }}
    />
  ),
}

const noop = () => undefined

export const NewListForm: StoryObj = {
  render: () => (
    <QueryClientProvider client={queryClient}>
      <div className="w-[340px] p-4">
        <ListForm
          list={null}
          canManage
          client={clientWith([])}
          onSaved={noop}
          onCancel={noop}
        />
      </div>
    </QueryClientProvider>
  ),
}

export const TermWithPublicTerm: StoryObj = {
  render: () => (
    <QueryClientProvider client={queryClient}>
      <div className="w-[340px] p-4">
        <TermForm
          workspaceId="ws"
          list={LISTS[0]}
          term={LISTS[0].terms[1]}
          canManage
          client={clientWith([])}
          onSaved={noop}
          onCancel={noop}
        />
      </div>
    </QueryClientProvider>
  ),
}

function ColumnListDemo({
  initial,
  allowOwn,
}: {
  initial: string | null
  allowOwn: boolean
}) {
  const [listId, setListId] = useState(initial)

  return (
    <QueryClientProvider client={queryClient}>
      <SharedListWorkspace value="ws">
        <div className="flex w-96 flex-col gap-3">
          <SharedListSelect
            listId={listId}
            options={
              listId ? [{ id: 't1', label: 'Human', lifecycle: 'active' }] : []
            }
            allowOwn={allowOwn}
            client={clientWith(LISTS)}
            onPick={(list) => setListId(list?.id ?? null)}
          />
        </div>
      </SharedListWorkspace>
    </QueryClientProvider>
  )
}

export const ColumnWithOwnChoices: StoryObj = {
  render: () => <ColumnListDemo initial={null} allowOwn />,
}

export const ColumnOnSharedList: StoryObj = {
  render: () => <ColumnListDemo initial="l1" allowOwn />,
}

export const NewSheetChoiceColumn: StoryObj = {
  render: () => <ColumnListDemo initial={null} allowOwn={false} />,
}
