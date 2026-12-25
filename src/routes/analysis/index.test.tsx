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

import * as analysisDefinitionsData from '#/lib/analysis-definitions-data'
import type { AnalysisDefinitionWire } from '#/lib/analysis-definitions-data'
import * as analysisStudioData from '#/lib/analysis-studio-data'
import type { AnalysisViewWire } from '#/lib/analysis-studio-data'
import type { ChartSpec, ChartType } from '#/lib/chart-spec'
import * as datasetExplorerData from '#/lib/dataset-explorer-data'
import * as userNames from '#/lib/user-names'

import { Route } from './index'

function storedChart(chart: {
  type?: ChartType
  datasets?: { datasetId: string }[]
}): ChartSpec {
  return {
    specVersion: 1,
    type: chart.type ?? 'line',
    datasets: chart.datasets ?? [],
    fields: {
      x: { fieldId: 'x' },
      y: { fieldId: 'y' },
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
      legend: { visible: false },
    },
    overlays: { errorBars: null },
  }
}

const mocks = vi.hoisted(() => {
  const view = (over: Partial<AnalysisViewWire>): AnalysisViewWire => ({
    id: 'view-1',
    workspace_id: 'ws-1',
    owner_user_id: 'user-1',
    name: 'View',
    display_id: null,
    version: 1,
    charts: [storedChart({ type: 'line', datasets: [{ datasetId: 'ds-1' }] })],
    source_revisions: [],
    export_settings: null,
    created_at: '2026-09-01T00:00:00.000Z',
    updated_at: '2026-09-02T00:00:00.000Z',
    ...over,
  })

  const search: Record<string, string | undefined> = {}
  const citations: { target_identifier: string }[] = []
  const definitions: AnalysisDefinitionWire[] = []

  vi.stubGlobal('fetch', async (): Promise<Response> =>
    Response.json(citations),
  )

  return {
    search,
    citations,
    definitions,
    views: [
      view({
        id: 'view-1',
        owner_user_id: 'user-1',
        name: 'VCD by day',
        display_id: 'AN-0001',
        version: 2,
      }),
      view({
        id: 'view-2',
        owner_user_id: 'user-2',
        name: 'Yield curve',
        display_id: 'AN-0002',
        version: 1,
      }),
    ],
  }
})

const DEFAULT_VIEWS = [...mocks.views]

function renderHome(citations: { target_identifier: string }[]) {
  mocks.citations.splice(0, mocks.citations.length, ...citations)
  const AnalysisHome = Route.options.component

  if (!AnalysisHome) throw new Error('the analysis route declares no component')

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/analysis/',
    component: AnalysisHome,
  })

  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(mocks.search)) {
    if (value !== undefined) params.set(key, String(value))
  }

  const suffix = params.size ? `?${params.toString()}` : ''

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: [`/analysis/${suffix}`] }),
    context: { context: { user: { id: 'user-1' } } },
  })

  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.spyOn(analysisStudioData, 'fetchAnalysisViews').mockImplementation(
    async () => mocks.views,
  )
  vi.spyOn(
    analysisDefinitionsData,
    'fetchAnalysisDefinitions',
  ).mockImplementation(async () => mocks.definitions)
  vi.spyOn(datasetExplorerData, 'fetchDatasetSummaries').mockResolvedValue([])
  vi.spyOn(userNames, 'useUserNames').mockReturnValue({
    names: {},
    loading: false,
    userLabel: (id: string) => id,
  })
})

afterEach(() => {
  cleanup()
  mocks.search = {}
  mocks.views = [...DEFAULT_VIEWS]
  mocks.definitions = []
  vi.restoreAllMocks()
})

describe('Analysis list — cited in records tab', () => {
  it('renders the cited rows on a direct load, not only after a click', async () => {
    mocks.search = { tab: 'cited' }

    renderHome([{ target_identifier: 'AN-0001' }])

    expect((await screen.findAllByText('AN-0001')).length).toBeGreaterThan(0)
    expect(screen.queryByText('No analyses yet')).toBeNull()
    expect(screen.queryByText('No analyses are cited in records')).toBeNull()
    expect(screen.queryAllByText('AN-0002')).toEqual([])
  })

  it('says the filter matched nothing rather than claiming no analyses', async () => {
    mocks.search = { tab: 'cited' }

    renderHome([])

    expect(
      await screen.findByText('No analyses are cited in records'),
    ).toBeTruthy()
    expect(screen.queryByText('No analyses yet')).toBeNull()
  })

  it('keeps the first-run copy when the workspace has no analyses at all', async () => {
    mocks.search = {}

    mocks.views = []
    renderHome([])

    expect(await screen.findByText('No analyses yet')).toBeTruthy()
  })
})

describe('Analysis list — chart views and statistics together', () => {
  it('lists a saved statistic beside the chart views and says which is which', async () => {
    mocks.definitions = [
      {
        id: 'def-12345678-0000',
        workspace_id: 'ws-1',
        owner_user_id: 'user-1',
        name: 'Titre summary',
        version: 1,
        definition: {
          kind: 'descriptive',
          datasets: [{ datasetId: 'ds-1' }],
        },
        source_revisions: [],
        created_at: '2026-09-03T00:00:00.000Z',
        updated_at: '2026-09-03T00:00:00.000Z',
      },
    ]

    renderHome([])

    expect(
      (await screen.findAllByText('Titre summary')).length,
    ).toBeGreaterThan(0)
    expect(screen.getByText('Statistics · descriptive')).toBeTruthy()
    expect(screen.getAllByText('Chart · line').length).toBe(2)

    expect(screen.queryByText('3 analyses')).toBeNull()
  })
})

describe('Analysis list — malformed saved spec (J-DAT-10)', () => {
  it('still lists every analysis when one stored spec has no datasets', async () => {
    mocks.search = { q: 'a' }
    mocks.views = [
      ...DEFAULT_VIEWS,
      {
        ...DEFAULT_VIEWS[0],
        id: 'view-3',
        display_id: 'AN-0003',
        name: 'Broken spec',
        charts: [storedChart({ type: 'line' })],
      },
    ]

    renderHome([])

    expect((await screen.findAllByText('AN-0003')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('AN-0001').length).toBeGreaterThan(0)
  })
})

describe('analysis list tab strip reflows at 400 % zoom (QA4-zoom-analysis)', () => {
  it('scrolls the tab strip instead of the page', async () => {
    renderHome([])

    const strip = (
      await screen.findByRole('navigation', {
        name: 'Analysis lists',
      })
    ).parentElement

    expect(strip).not.toBeNull()
    expect(strip!.className).toContain('overflow-x-auto')
  })
})
