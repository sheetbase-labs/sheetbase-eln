import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { dropSharedReads } from '#/lib/data-client'

import { Route } from './results'

interface FixtureState {
  urls: string[]
  links: unknown[]
  datasets: unknown[]
}

const fixture = vi.hoisted(() => {
  const state: FixtureState = { urls: [], links: [], datasets: [] }

  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL): Promise<Response> => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        'http://localhost',
      )

      state.urls.push(`${url.pathname}${url.search}`)

      const rows = url.pathname.endsWith('/record_links')
        ? state.links
        : url.pathname.includes('dataset_list_summary')
          ? state.datasets
          : url.pathname.endsWith('/analysis_views')
            ? [
                {
                  id: 'an-7',
                  display_id: 'AN-0007',
                  name: 'VCD by day',
                  charts: [],
                },
              ]
            : url.pathname.endsWith('/records')
              ? [{ decision: null, decision_notes: null }]
              : []

      return Response.json(rows)
    },
  )

  return state
})

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

const LINKS = [
  {
    id: 'l-1',
    target_kind: 'dataset',
    target_identifier: 'DS-0320',
    target_record_id: 'ds-320',
    link_type: 'dataset',
    created_at: '2026-09-25T10:00:00.000Z',
  },
  {
    id: 'l-2',
    target_kind: 'dataset',
    target_identifier: 'DS-0311',
    target_record_id: 'ds-311',
    link_type: 'general',
    created_at: '2026-09-25T10:01:00.000Z',
  },
  {
    id: 'l-3',
    target_kind: 'analysis',
    target_identifier: 'AN-0007',
    target_record_id: 'an-7',
    link_type: 'analysis',
    created_at: '2026-09-25T10:02:00.000Z',
  },
  {
    id: 'l-4',
    target_kind: 'protocol_template',
    target_identifier: 'PRT-0001',
    target_record_id: 'pr-1',
    link_type: 'protocol',
    created_at: '2026-09-25T10:03:00.000Z',
  },
]

const DATASET_ROWS = [
  {
    display_id: 'DS-0320',
    name: 'Ambr 250 harvest',
    model: 'ViCell v2',
    row_count: 96,
    issue_count: 0,
  },
  {
    display_id: 'DS-0311',
    name: 'Capillary isoelectric focusing',
    model: 'Titer v1',
    row_count: 12,
    issue_count: 2,
  },
]

function renderResults() {
  const ResultsRoute = Route.options.component

  if (!ResultsRoute) throw new Error('The results route declares a component.')

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/experiments/$expId/data/results',
    component: ResultsRoute,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({
      initialEntries: ['/experiments/exp-1/data/results'],
    }),
  })

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  fixture.urls.length = 0
  fixture.links = LINKS
  fixture.datasets = DATASET_ROWS
})

afterEach(() => {
  cleanup()
  dropSharedReads()
})

describe('experiment results', () => {
  it('reads the result datasets through one display-id filter', async () => {
    renderResults()

    expect(await screen.findByText('Ambr 250 harvest')).toBeTruthy()
    expect(screen.getByText('Capillary isoelectric focusing')).toBeTruthy()

    const datasetReads = fixture.urls.filter((url) =>
      url.includes('dataset_list_summary'),
    )

    expect(datasetReads).toHaveLength(1)
    expect(datasetReads[0]).toContain('display_id=in.(DS-0320,DS-0311)')
    expect(datasetReads[0]).toContain('select=')
  })

  it('names each section for what it lists', async () => {
    renderResults()

    const analyses = (await screen.findByText('Analyses')).closest('section')!
    const datasets = screen.getByText('Datasets').closest('section')!
    expect(await within(analyses).findByText('VCD by day')).toBeTruthy()
    expect(await within(datasets).findByText('Ambr 250 harvest')).toBeTruthy()
  })
})
