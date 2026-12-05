import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import {
  TableBasedOnDialog,
  TableSubtypeOf,
  TableSubtypesList,
  NewTableSubtypeDialog,
} from '#/components/models/dataset-subtype-ui'
import { measurementTableKeys } from '#/components/models/dataset-subtype-data'
import type { MeasurementTable } from '#/components/models/dataset-subtype-data'
import { modelTypeQueryKeys } from '#/components/models/model-subtype-data'
import {
  BasedOnDialog,
  NewSubtypeDialog,
  SubtypeObjects,
  SubtypeOf,
  SubtypesList,
} from '#/components/models/model-subtype-ui'
import { recordModelQueryKeys } from '#/components/models/models-data'
import { screenQueryClient, screenRoutes } from './screen-stories'
import { WORKSPACE_ID, cellCultureFields, modelTypes } from './model-fixtures'

const tables: MeasurementTable[] = [
  { id: 'tbl-1', name: 'Cell counts', parentId: null },
  { id: 'tbl-2', name: 'Viability counts', parentId: 'tbl-1' },
  { id: 'tbl-3', name: 'Plate reads', parentId: null },
]

const client = screenQueryClient({
  data: [
    { key: modelTypeQueryKeys.all, value: modelTypes },
    {
      key: [...modelTypeQueryKeys.all, 'objects', 'cell_culture'],
      value: [
        {
          id: 'e-1',
          identifier: 'CC-0007',
          name: 'CHO-K1 expansion',
          href: '/experiments',
          customFields: { cell_line: 'CHO-K1', passage: 12 },
        },
        {
          id: 'e-2',
          identifier: 'CC-0008',
          name: 'HEK293 thaw',
          href: '/experiments',
          customFields: { cell_line: 'HEK293', passage: 3 },
        },
      ],
    },
    {
      key: [...recordModelQueryKeys.fields('cell_culture'), 'current'],
      value: cellCultureFields,
    },
    { key: measurementTableKeys.all, value: tables },
    { key: measurementTableKeys.inherited('tbl-2'), value: [] },
  ],
})

const emptyClient = screenQueryClient({
  data: [
    { key: modelTypeQueryKeys.all, value: modelTypes },
    {
      key: [...modelTypeQueryKeys.all, 'objects', 'perfusion_run'],
      value: [],
    },
    {
      key: [...recordModelQueryKeys.fields('perfusion_run'), 'current'],
      value: [],
    },
  ],
})

const meta = {
  title: 'Models/Subtypes',
  parameters: {
    tanstack: {
      router: {
        route: screenRoutes('/models', [
          '/models/$modelId',
          '/models/$modelId/records/new',
          '/experiments',
        ]),
        path: '/models',
      },
    },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const noop = () => {}

export const SubtypeOfParent: Story = {
  render: () => (
    <div className="text-label text-fg-muted">
      <SubtypeOf modelKey="cell_culture" />
    </div>
  ),
}

export const SubtypesInHeader: Story = {
  render: () => (
    <div className="text-label text-fg-muted">
      <SubtypesList modelKey="experiment" />
    </div>
  ),
}

export const TypedRecords: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className="flex h-[360px] w-[820px] max-w-full">
      <SubtypeObjects modelKey="cell_culture" />
    </div>
  ),
}

export const TypedRecordsEmpty: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <QueryClientProvider client={emptyClient}>
      <div className="flex h-[300px] w-[820px] max-w-full">
        <SubtypeObjects modelKey="perfusion_run" />
      </div>
    </QueryClientProvider>
  ),
}

export const NewSubtype: Story = {
  render: () => (
    <NewSubtypeDialog
      open
      onOpenChange={noop}
      workspaceId={WORKSPACE_ID}
      parentKey="experiment"
      parentName="Experiment"
    />
  ),
}

export const BasedOn: Story = {
  render: () => (
    <BasedOnDialog
      open
      onOpenChange={noop}
      model={{ id: 'mt-2', key: 'perfusion_run', name: 'Perfusion run' }}
    />
  ),
}

export const TableSubtypeOfParent: Story = {
  render: () => (
    <div className="text-label text-fg-muted">
      <TableSubtypeOf id="tbl-2" />
    </div>
  ),
}

export const TableSubtypes: Story = {
  render: () => (
    <div className="text-label text-fg-muted">
      <TableSubtypesList id="tbl-1" />
    </div>
  ),
}

export const NewTableSubtype: Story = {
  render: () => (
    <NewTableSubtypeDialog
      open
      onOpenChange={noop}
      parent={{ id: 'tbl-1', name: 'Cell counts' }}
    />
  ),
}

export const TableBasedOn: Story = {
  render: () => (
    <TableBasedOnDialog
      open
      onOpenChange={noop}
      table={{ id: 'tbl-2', name: 'Viability counts' }}
    />
  ),
}
