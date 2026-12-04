import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ImportUploadFlow } from '#/components/import/import-flow'
import { PluginPullPanel } from '#/components/import/plugin-pull-panel'
import type { CanonicalDatasetWire } from '#/lib/dataset-explorer-data'
import type { PublishedSchemaOption } from '#/lib/dataset-product'

const WORKSPACE_ID = '0198d970-e266-4000-8000-00000000ffff'
const DATASETS_QUERY_KEY = ['ui-port', 'import', 'datasets'] as const
const SCHEMAS_QUERY_KEY = ['ui-port', 'import', 'schemas'] as const

function dataset(
  overrides: Partial<CanonicalDatasetWire> = {},
): CanonicalDatasetWire {
  return {
    id: 'ds-1',
    display_id: 'DS-0001',
    name: 'ELISA capsid titre',
    resource_name: 'scientific_rows_1',
    schema_version: 1,
    lifecycle: 'active',
    columns: [
      {
        id: 'field-1',
        field_name: 'raw',
        label: 'Raw',
        display_order: 1,
        logical_type: 'decimal',
        nullable: true,
        unit: { storageUnit: 'NTU' },
        validation: {},
        width: null,
        options: [],
      },
    ],
    ...overrides,
  }
}

const schemas: PublishedSchemaOption[] = [
  {
    schemaDefinitionId: 'sd-1',
    schemaVersionId: 'sv-1',
    key: 'plate-reader',
    name: 'Plate reader results',
    description: 'Absorbance and fluorescence plate reads',
    version: 2,
  },
]

function client(
  datasets: CanonicalDatasetWire[] | 'loading',
  publishedSchemas: PublishedSchemaOption[] = schemas,
) {
  const instance = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,

        queryFn: () => new Promise(() => {}),
      },
    },
  })

  if (datasets !== 'loading') {
    instance.setQueryData(DATASETS_QUERY_KEY, datasets)
  }

  instance.setQueryData(SCHEMAS_QUERY_KEY, publishedSchemas)

  return instance
}

const meta = {
  title: 'Import/Upload flow',
  component: ImportUploadFlow,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <QueryClientProvider client={client([dataset()])}>
        <div className="w-[900px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: { workspaceId: WORKSPACE_ID, createdByUserId: 'user-1' },
} satisfies Meta<typeof ImportUploadFlow>

export default meta

type Story = StoryObj<typeof meta>

export const AppendOrCreate: Story = {}

export const SingleDataset: Story = {
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={client([
          dataset(),
          dataset({ id: 'ds-2', display_id: 'DS-0002', name: 'Hold time' }),
        ])}
      >
        <div className="w-[900px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
}

export const EmptyWorkspace: Story = {
  decorators: [
    (Story) => (
      <QueryClientProvider client={client([])}>
        <div className="w-[900px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
}

export const ReadingDatasets: Story = {
  decorators: [
    (Story) => (
      <QueryClientProvider client={client('loading')}>
        <div className="w-[900px] max-w-full">
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
}

export const DatasetReadRefused: Story = {
  decorators: [
    (Story) => {
      const refused = new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            queryFn: () => Promise.reject(new Error('offline')),
          },
        },
      })

      refused.setQueryData(SCHEMAS_QUERY_KEY, schemas)

      return (
        <QueryClientProvider client={refused}>
          <div className="w-[900px] max-w-full">
            <Story />
          </div>
        </QueryClientProvider>
      )
    },
  ],
}

export const ConnectorParameters: Story = {
  render: () => (
    <PluginPullPanel
      connectors={[
        {
          extensionId: 'fixture-extension',
          extensionKey: 'fixture-instrument',
          extensionName: 'Instrument plugin fixture',
          manifestId: 'fixture-instrument',
          manifestVersion: '1.0.0',
          point: 'connectors',
          id: 'plate',
          name: 'plugin.fixture-instrument.plate',
          declaration: {
            id: 'plate',
            title: 'Plate readout',
            description: 'Pull a plate from the selected instrument.',
            hosts: ['instrument.example'],
            parameters: [
              {
                name: 'plate',
                type: 'text',
                label: 'Plate ID',
                required: true,
              },
            ],
            settings: [
              {
                name: 'endpoint',
                label: 'Endpoint',
                required: true,
                secret: false,
              },
            ],
            runner: { kind: 'python', entry: 'plate:run' },
            parse: { kind: 'python', entry: 'plate:parse' },
          },
        },
      ]}
      onFile={() => undefined}
    />
  ),
}
