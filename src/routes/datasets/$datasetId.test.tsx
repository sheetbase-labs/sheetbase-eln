import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Route as DetailRoute } from './$datasetId'
import { parseDatasetDetailSearch } from './-dataset-search'
import { Route as IndexRoute } from './$datasetId/index'
import { notebookDataClient } from '#/lib/notebook-data'

const DetailLayout = DetailRoute.options.component
const DetailIndex = IndexRoute.options.component

if (!DetailLayout || !DetailIndex)
  throw new Error('dataset detail routes must declare components')

const summaryWire = {
  id: 'ds-1',
  display_id: 'DS-0001',
  name: 'Ambr dataset',
  model: 'ambr',
  project_id: null,
  created_by_user_id: 'user-1',
  row_count: 31,
  issue_count: 0,
  out_of_range_count: 0,
  missing_unit_count: 0,
  missing_unit_fields: [],
  experiment_display_id: null,
  review_state: null,
  updated_at: '2026-09-25T10:11:00.000Z',
  archived_at: null,
}

const previewFields = [
  {
    field_id: 'f-1',
    key: 'sample',
    label: 'Sample',
    logical_type: 'text',
  },
  {
    field_id: 'f-2',
    key: 'titre',
    label: 'Titre',
    logical_type: 'number',
  },
]

let summaryExperimentId: string | null = null
let summaryFails = false
let summaryOverrides: Partial<typeof summaryWire> = {}

let preview = {
  totalCount: 31,
  rows: [{ rowId: 'r-1', values: { 'f-1': 'S-0042', 'f-2': 1.8 } }],
}

const list = vi.fn(async (resource: string) => {
  if (resource === 'datasets') return [{ schema_version_id: 'sv-1' }]

  if (resource === 'dataset_schema_version_fields') return previewFields

  return []
})

const rpc = vi.fn(async (name: string) => {
  if (name === 'dataset_list_summary') {
    if (summaryFails) throw new Error('Failed to fetch')

    return [
      {
        ...summaryWire,
        experiment_display_id: summaryExperimentId,
        ...summaryOverrides,
      },
    ]
  }

  if (name === 'dataset_version_list') return []

  if (name === 'query_dataset_rows') return preview

  if (name === 'audit_events')
    return { events: [], hasMore: false, nextCursor: null, formatVersion: 1 }

  return []
})

vi.spyOn(notebookDataClient, 'list').mockImplementation(list)

vi.spyOn(notebookDataClient, 'rpc').mockImplementation(rpc)

const context = { user: { id: 'user-1', name: 'Priya' } }

function renderRoute(path = '/datasets/ds-1') {
  const root = createRootRoute()

  const detail = createRoute({
    getParentRoute: () => root,
    path: '/datasets/$datasetId',
    validateSearch: DetailRoute.options.validateSearch,
    component: DetailLayout,
  })

  const index = createRoute({
    getParentRoute: () => detail,
    path: '/',
    component: DetailIndex,
  })

  const rows = createRoute({
    getParentRoute: () => detail,
    path: '/rows',
    component: () => null,
  })

  const splat = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([detail.addChildren([index, rows]), splat]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { context },
  })

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

beforeEach(() => {
  preview = {
    totalCount: 31,
    rows: [{ rowId: 'r-1', values: { 'f-1': 'S-0042', 'f-2': 1.8 } }],
  }
  list.mockClear()
  rpc.mockClear()
  summaryExperimentId = null
  summaryFails = false
  summaryOverrides = {}
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 0))
  vi.clearAllMocks()
})

const validateSearch = parseDatasetDetailSearch

describe('dataset detail tab search parameter', () => {
  it('accepts only the three data tabs', () => {
    expect(validateSearch({ view: 'imports' })).toEqual({ view: 'imports' })
    expect(validateSearch({ view: 'used-by' })).toEqual({ view: 'used-by' })
    expect(validateSearch({ view: 'history' })).toEqual({ view: 'history' })
    expect(validateSearch({ view: 'columns' })).toEqual({ view: undefined })
    expect(validateSearch({})).toEqual({ view: undefined })
  })

  it('links each tab to its own search parameter', async () => {
    renderRoute()

    const imports = (await screen.findByText('Imports')).closest('a')
    const usedBy = screen.getByText('Used by').closest('a')
    const history = screen.getByText('History').closest('a')
    expect(imports?.getAttribute('href')).toBe('/datasets/ds-1?view=imports')
    expect(usedBy?.getAttribute('href')).toBe('/datasets/ds-1?view=used-by')
    expect(history?.getAttribute('href')).toBe('/datasets/ds-1?view=history')
  })

  it('offers Chart and Statistics on every tab, opening the studio on this dataset', async () => {
    for (const pathname of ['/datasets/ds-1', '/datasets/ds-1/rows']) {
      renderRoute(pathname)
      await screen.findByRole('button', { name: 'More dataset actions' })

      for (const [label, mode] of [
        ['Chart', 'chart'],
        ['Statistics', 'analyse'],
      ] as const) {
        const href = (await screen.findByText(label))
          .closest('a')
          ?.getAttribute('href')

        const url = new URL(href ?? '', 'http://localhost')
        expect(url.pathname).toBe('/analysis/new')
        expect(url.searchParams.get('mode')).toBe(mode)
        expect(url.searchParams.get('dataset')).toBe('ds-1')
        expect(url.searchParams.get('returnTo')).toBe('/datasets/ds-1')
      }

      cleanup()
    }
  })

  it('names the experiment that made the dataset as a link, and climbs through it', async () => {
    summaryExperimentId = 'EXP-0142'

    renderRoute()

    const hrefs = (await screen.findAllByText('EXP-0142')).map((node) =>
      node.closest('a')?.getAttribute('href'),
    )

    expect(hrefs).toContain('/experiments/EXP-0142')
  })

  it('renders the panel selected by the view search parameter', async () => {
    for (const [view, text] of [
      ['imports', 'No imports yet'],
      ['used-by', 'Nothing references this dataset yet'],
      ['history', 'No recorded activity yet'],
    ] as const) {
      renderRoute(`/datasets/ds-1?view=${view}`)
      expect(await screen.findByText(text)).toBeTruthy()
      cleanup()
    }
  })

  it('renders the Overview screen when no tab is selected', async () => {
    preview = {
      totalCount: 31,
      rows: [{ rowId: 'r-1', values: { 'f-1': 'S-0042', 'f-2': 1.8 } }],
    }

    renderRoute()

    expect(await screen.findByText('S-0042')).toBeTruthy()
    expect(screen.getByText('Titre')).toBeTruthy()
    expect(screen.getByText('1 of 31')).toBeTruthy()

    expect(screen.queryByText('Open all rows')).toBeNull()
    expect(screen.getByText('Checks')).toBeTruthy()
    expect(
      screen.getByText(
        'No value flags, nothing out of limits, no missing units.',
      ),
    ).toBeTruthy()
  })

  it('says so when the dataset has no rows yet', async () => {
    preview = { totalCount: 0, rows: [] }

    renderRoute()
    expect(
      await screen.findByText(
        'No rows yet. Import a file or add rows in a sheet.',
      ),
    ).toBeTruthy()
  })

  it('does not call a dataset missing when the read failed', async () => {
    summaryFails = true

    renderRoute()
    expect(await screen.findByText('Couldn’t load this dataset')).toBeTruthy()
    expect(screen.queryByText('Dataset not found')).toBeNull()
  })

  it('colours a problem the same in the header and in Checks', async () => {
    summaryOverrides = { issue_count: 1, out_of_range_count: 1 }

    renderRoute()
    await screen.findAllByText('1 out of range')

    const dots = [
      ...document.querySelectorAll('[data-slot="status"] > span[aria-hidden]'),
    ]

    expect(dots.length).toBeGreaterThanOrEqual(2)

    for (const dot of dots) {
      expect(dot.className).toContain('text-danger')
      expect(dot.className).not.toContain('text-warning')
    }
  })
})
