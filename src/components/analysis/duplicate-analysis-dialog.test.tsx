import { choose } from '../../../tests/unit/picker'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type { AnalysisViewWire } from '#/lib/analysis-studio-data'
import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'
import { DuplicateAnalysisDialog } from './duplicate-analysis-dialog'

const inserted: unknown[] = []

let summaries: Array<{ id: string; name: string }> = []

const columnsByDataset = new Map<string, Array<{ id: string; label: string }>>()

const elements = {
  list: async (resource: string, query: string) => {
    if (resource === 'datasets') {
      const match = /id=eq\.([^&]+)/.exec(query)
      const id = match ? decodeURIComponent(match[1]) : null

      const rows = id
        ? [
            summaries.find((item) => item.id === id) ?? {
              id,
              name: id,
            },
          ]
        : summaries

      return rows.map((item) => ({
        id: item.id,
        name: item.name,
        workspace_id: 'ws',
        schema_version_id: `sv-${item.id}`,
        description: null,
        lifecycle: 'active',
        revision: 3,
      }))
    }

    if (resource === 'dataset_schema_version_fields') {
      const single = /schema_version_id=eq\.([^&]+)/.exec(query)?.[1]
      const many = /schema_version_id=in\.\(([^)]*)\)/.exec(query)?.[1]

      const versions = single
        ? [decodeURIComponent(single)]
        : (many ?? '').split(',')

      return versions.flatMap((version) => {
        const id = version.replace(/^sv-/, '')

        return (columnsByDataset.get(id) ?? []).map((column, index) => ({
          schema_version_id: version,
          field_id: column.id,
          label: column.label,
          display_order: index,
          logical_type: 'decimal',
          nullable: true,
          quantity: null,
          validation: {},
        }))
      })
    }

    if (resource === 'dataset_schema_versions') {
      const single = /id=eq\.([^&]+)/.exec(query)?.[1]
      const many = /id=in\.\(([^)]*)\)/.exec(query)?.[1]

      const versions = single
        ? [decodeURIComponent(single)]
        : (many ?? '').split(',')

      return versions.map((version) => ({
        id: version,
        schema_id: `sd-${version.replace(/^sv-/, '')}`,
        version: 1,
      }))
    }

    if (resource === 'dataset_schema_definitions')
      return [
        { id: 'sd-ds-a', name: 'Plate', key: 'plate' },
        { id: 'sd-ds-b', name: 'Plate', key: 'plate' },
      ]

    return []
  },
  insert: async (_resource: string, body: JsonObject) => {
    inserted.push(body)

    return { id: 'view-2' }
  },
}

// SAFETY: the dialog reads and inserts through these two client methods only.
const client = elements as DataClient

const col = (id: string, label: string) => ({
  id,
  label,
  logicalType: 'decimal',
})

const view: AnalysisViewWire = {
  id: 'view-1',
  workspace_id: 'ws',
  owner_user_id: 'u',
  name: 'Dose response',
  display_id: null,
  version: 1,
  charts: [
    {
      specVersion: 1,
      type: 'scatter',
      datasets: [{ datasetId: 'ds-a' }],
      fields: {
        x: { fieldId: 'f1' },
        y: { fieldId: 'f2' },
        series: null,
        color: null,
        size: null,
        facet: null,
      },
      filters: [],
      transformations: [],
      typeParams: {},
      display: {
        axes: { x: { scale: 'linear' }, y: { scale: 'linear' } },
        series: [],
      },
      overlays: { errorBars: null },
    },
  ],
  source_revisions: [],
  export_settings: null,
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-01T00:00:00Z',
}

async function mount() {
  const queryClient = new QueryClient()

  const root = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <DuplicateAnalysisDialog
          view={view}
          workspaceId="ws"
          userId="u"
          open
          onOpenChange={vi.fn()}
          client={client}
        />
      </QueryClientProvider>
    ),
  })

  const analysis = createRoute({
    getParentRoute: () => root,
    path: '/analysis/$analysisId',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([analysis]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  render(<RouterProvider router={router} />)

  return router
}

beforeEach(() => {
  inserted.length = 0
  summaries = []
  columnsByDataset.clear()
})

afterEach(cleanup)

describe('DuplicateAnalysisDialog', () => {
  it('copies the analysis onto a dataset whose columns match by name', async () => {
    const user = userEvent.setup()
    summaries = [
      { id: 'ds-a', name: 'Plate 1' },
      { id: 'ds-b', name: 'Plate 2' },
    ]
    columnsByDataset.set('ds-a', [col('f1', 'Dose'), col('f2', 'Signal')])
    columnsByDataset.set('ds-b', [col('g1', 'dose'), col('g2', 'Signal')])
    const router = await mount()
    await choose(user, /Dataset/, /Plate 2/)
    expect(await screen.findByText(/Dose → dose/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Save copy' }))
    await waitFor(() => expect(inserted).toHaveLength(1))

    const body = z
      .object({
        name: z.string(),
        charts: z.array(
          z.object({
            fields: z.object({
              x: z.object({ fieldId: z.string() }),
            }),
            datasets: z.array(z.object({ datasetId: z.string() })),
          }),
        ),
      })
      .parse(inserted[0])

    const spec = body.charts[0]

    expect(body.name).toBe('Dose response on Plate 2')
    expect(spec.fields.x.fieldId).toBe('g1')
    expect(spec.datasets).toEqual([{ datasetId: 'ds-b' }])
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/analysis/view-2'),
    )
  })

  it('names the missing column and offers no copy', async () => {
    const user = userEvent.setup()
    summaries = [{ id: 'ds-b', name: 'Plate 2' }]
    columnsByDataset.set('ds-a', [col('f1', 'Dose'), col('f2', 'Signal')])
    columnsByDataset.set('ds-b', [col('g1', 'Dose')])
    await mount()
    await choose(user, /Dataset/, /Plate 2/)
    expect(await screen.findByText(/no column matching Signal/)).toBeTruthy()
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Save copy' })
        .disabled,
    ).toBe(true)
    expect(inserted).toHaveLength(0)
  })
})
