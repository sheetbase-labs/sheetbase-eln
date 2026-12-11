import { cleanup, render as plainRender, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ModelFieldDefinition } from '#/lib/model-fields'
import { fetchModelFields } from '#/lib/model-fields'
import { notebookDataClient } from '#/lib/notebook-data'
import { dropSharedReads } from '#/lib/data-client'
import { fetchModelTypes } from '#/lib/model-subtypes'
import type { TimelineEventWire } from '#/lib/sign-002'
import type { RecordModelRecord as ModelRecord } from './models-data'
import { recordModelDetailQueryKeys, recordModelQueryKeys } from './models-data'
import { modelTypeQueryKeys } from './model-subtype-data'
import { RecordModelDetails } from './record-model-record'

const queryClients = new Set<QueryClient>()

const transport = vi.hoisted(() => {
  const fetch = vi.fn<typeof globalThis.fetch>()

  vi.stubGlobal('fetch', fetch)

  return fetch
})

async function render(
  ui: ReactElement,
  options: {
    prefetch?: boolean
    waitForLoaded?: boolean
    records?: () => Promise<Response>
  } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  queryClients.add(client)
  dropSharedReads()
  vi.stubGlobal('fetch', transport)
  transport.mockImplementation((input) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      'http://localhost',
    )

    switch (url.pathname) {
      case '/api/db/record_models':
        return Promise.resolve(
          Response.json(
            url.searchParams.has('key')
              ? [{ name: 'Cell bank', current_version: 4 }]
              : [],
          ),
        )
      case '/api/db/records':
        return options.records?.() ?? Promise.resolve(Response.json([record]))
      case '/api/db/record_model_versions':
        return Promise.resolve(
          Response.json([
            {
              definition: {
                fields: fields.map((field) => ({
                  ...field,
                  field_name: field.fieldName,
                  logical_type: field.logicalType,
                  display_order: field.displayOrder,
                  default_value: field.defaultValue,
                })),
              },
            },
          ]),
        )
      case '/api/db/rpc/record_timeline':
        return Promise.resolve(Response.json(timeline))
      default:
        return Promise.resolve(Response.json([]))
    }
  })

  if (options.prefetch !== false)
    await Promise.all([
      client.fetchQuery({
        queryKey: recordModelQueryKeys.model('cell_bank'),
        queryFn: async () =>
          (
            await notebookDataClient.list('record_models', '?key=eq.cell_bank')
          )[0],
      }),
      client.fetchQuery({
        queryKey: recordModelDetailQueryKeys.record('rec-1'),
        queryFn: async () =>
          (await notebookDataClient.list('records', '?id=eq.rec-1'))[0],
      }),
      client.fetchQuery({
        queryKey: modelTypeQueryKeys.all,
        queryFn: () => fetchModelTypes(notebookDataClient),
      }),
      client.fetchQuery({
        queryKey: [...recordModelQueryKeys.fields('cell_bank'), 'version-1'],
        queryFn: () =>
          fetchModelFields(notebookDataClient, 'cell_bank', true, 'version-1'),
      }),
      client.fetchQuery({
        queryKey: recordModelDetailQueryKeys.timeline('rec-1'),
        queryFn: () =>
          notebookDataClient.rpc('record_timeline', { p_record_id: 'rec-1' }),
      }),
    ])

  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  const result = plainRender(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  if (options.waitForLoaded !== false) await screen.findByText('Details')

  return { ...result, client }
}

const record: ModelRecord = {
  id: 'rec-1',
  identifier: 'CB-0012',
  title: 'HEK293 WCB lot 3',
  kind: 'cell_bank',
  status: 'draft',
  custom_fields: null,
  properties: null,
  tags: [],
  created_at: '2026-07-14T00:00:00.000Z',
  updated_at: '2026-09-25T00:00:00.000Z',
  archived_at: null,
  model_version_id: 'version-1',
  model_version: { version: 1 },
}

let timeline: TimelineEventWire[] = []
let fields: ModelFieldDefinition[] = []

afterEach(() => {
  cleanup()
  queryClients.forEach((client) => client.clear())
  queryClients.clear()
  timeline = []
  fields = []
  record.custom_fields = null
  vi.unstubAllGlobals()
})

describe('RecordModelDetails', () => {
  it('shows date fields in the same format as the record metadata', async () => {
    record.custom_fields = { frozen_on: '2026-05-02' }
    fields = [
      {
        id: 'f1',
        fieldName: 'frozen_on',
        label: 'Frozen on',
        logicalType: 'date',
        modelKey: 'cell_bank',
        description: null,
        displayOrder: 0,
        nullable: true,
        defaultValue: null,
        unit: null,
        validation: {},
        lifecycle: 'active',
        options: [],
      },
    ]
    await render(<RecordModelDetails modelKey="cell_bank" recordId="rec-1" />)

    expect(await screen.findByText('2 May 2026')).toBeTruthy()
    expect(screen.queryByText('2026-05-02')).toBeNull()
  })
})
