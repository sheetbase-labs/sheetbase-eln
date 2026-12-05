import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { Route } from './$analysisId'
import { analysisStudioDataClient } from '#/lib/analysis-studio-data'
import type { AnalysisViewSourceStatus } from '#/lib/analysis-studio-data'
import { analysisDefinitionsDataClient } from '#/lib/analysis-definitions-data'
import type { JsonObject } from '#/lib/workspace-admin'
import { notebookDataClient } from '#/lib/notebook-data'

interface DatasetSummary {
  id: string
  uuid: string
  projectId: string
  experimentId: string
}

interface SourceColumn {
  id: string
  label: string
  logicalType: string
}

interface SavedAnalysis {
  id: string
  workspace_id: string
  owner_user_id: string
  name: string
  display_id: string
  version: number
  charts: object[]
  source_revisions: object[]
  export_settings: null
  created_at: string
  updated_at: string
}

const DS = '11111111-1111-4111-8111-111111111111'

let views: SavedAnalysis[] = []
let datasets: DatasetSummary[] = []
let columns: SourceColumn[] = []

let sourceStatusAnswer: () => Promise<AnalysisViewSourceStatus | null> =
  async () => null

const updates: Array<{ id: string; charts: z.core.util.JSONType[] }> = []

const VIEW = {
  id: 'view-1',
  workspace_id: 'ws-1',
  owner_user_id: 'user-1',
  name: 'Clarification trend',
  display_id: 'AV-0007',
  version: 3,
  charts: [
    {
      specVersion: 1,
      type: 'line',
      datasets: [{ datasetId: DS }],
      fields: {
        x: { fieldId: '22222222-2222-4222-8222-222222222222' },
        y: { fieldId: '55555555-5555-4555-8555-555555555555' },
        series: null,
      },
      display: {
        axes: {
          x: { label: 'Load', scale: 'linear' },
          y: { label: 'Y', scale: 'linear' },
        },
        series: [],
      },
      filters: [],
      transformations: [],
      typeParams: {},
      overlays: { errorBars: null, references: [] },
    },
  ],
  source_revisions: [],
  export_settings: null,
  created_at: '2026-09-01T00:00:00.000Z',
  updated_at: '2026-09-02T00:00:00.000Z',
}

function sourceStatus(
  state: AnalysisViewSourceStatus['state'],
): AnalysisViewSourceStatus {
  return {
    viewId: 'view-1',
    displayId: 'AV-0007',
    name: 'Clarification trend',
    version: 3,
    state,
    staleCount: state === 'stale' ? 1 : 0,
    removedCount: 0,
    sources: [],
    citedByCount: 0,
    citedByLockedCount: 0,
    acknowledged: null,
  }
}

function renderView() {
  const AnalysisView = Route.options.component

  if (!AnalysisView) throw new Error('the analysis route has no component')

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const root = createRootRoute()

  const analysis = createRoute({
    getParentRoute: () => root,
    path: '/analysis/$analysisId',
    component: AnalysisView,
  })

  const analysisList = createRoute({
    getParentRoute: () => root,
    path: '/analysis',
    component: () => null,
  })

  const project = createRoute({
    getParentRoute: () => root,
    path: '/projects/$projectId',
    component: () => null,
  })

  const experiment = createRoute({
    getParentRoute: () => root,
    path: '/experiments/$expId',
    component: () => null,
  })

  const dataset = createRoute({
    getParentRoute: () => root,
    path: '/datasets/$datasetId',
    component: () => null,
  })

  const router = createRouter({
    routeTree: root.addChildren([
      analysis,
      analysisList,
      project,
      experiment,
      dataset,
    ]),
    history: createMemoryHistory({ initialEntries: ['/analysis/view-1'] }),
    context: {
      auth: {
        user: { id: 'u1', name: 'Ada' },
        workspace: { id: 'ws1', role: 'owner' },
      },
      context: {
        user: { id: 'u1', name: 'Ada' },
        workspace: { id: 'ws1', role: 'owner' },
      },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  views = [VIEW]
  datasets = []
  columns = []
  updates.length = 0
  sourceStatusAnswer = async () => null

  vi.spyOn(analysisStudioDataClient, 'list').mockImplementation(
    async (resource: string): Promise<object[]> => {
      if (resource === 'analysis_views') return views

      if (resource === 'analysis_view_versions') return []

      if (resource === 'datasets')
        return [
          {
            id: DS,
            workspace_id: 'ws-1',
            schema_version_id: 'sv-1',
            name: 'Clarification runs',
            lifecycle: 'active',
            revision: 3,
          },
        ]

      if (resource === 'dataset_schema_version_fields')
        return columns.map((column, index) => ({
          field_id: column.id,
          label: column.label,
          logical_type: column.logicalType,
          display_order: index,
          lifecycle: 'active',
          quantity: null,
        }))

      if (resource === 'dataset_schema_versions')
        return [{ id: 'sv-1', version: 2 }]

      if (resource === 'dataset_value_flags') return []

      return []
    },
  )

  vi.spyOn(analysisStudioDataClient, 'rpc').mockImplementation(
    async (name: string): Promise<object | null> => {
      if (name === 'analysis_view_source_status') return sourceStatusAnswer()

      if (name === 'analysis_view_citations') return []

      if (name === 'query_dataset_rows')
        return { rows: [], totalCount: 3, datasetRevision: 3 }

      if (name === 'set_record_favourite') return null

      return null
    },
  )

  vi.spyOn(analysisStudioDataClient, 'patch').mockImplementation(
    async (_resource: string, query: string, row: JsonObject) => {
      const id = decodeURIComponent(/id=eq\.([^&]+)/.exec(query)?.[1] ?? '')
      const charts = z.array(z.json()).parse(row.charts)

      updates.push({ id, charts })

      return [{ ...VIEW, version: 4 }]
    },
  )

  vi.spyOn(analysisDefinitionsDataClient, 'list').mockResolvedValue([])

  vi.spyOn(notebookDataClient, 'list').mockImplementation(
    async (resource: string): Promise<object[]> => {
      if (resource === 'projects')
        return [{ id: 'prj-1', title: 'Clarification programme' }]

      if (resource === 'user_favourites') return []

      return []
    },
  )

  vi.spyOn(notebookDataClient, 'rpc').mockImplementation(
    async (name: string): Promise<object | null> => {
      if (name === 'dataset_list_summary')
        return datasets.map((dataset) => ({
          id: dataset.uuid,
          display_id: dataset.id,
          name: 'Clarification runs',
          model: null,
          project_id: dataset.projectId,
          created_by_user_id: null,
          row_count: 3,
          issue_count: 0,
          out_of_range_count: 0,
          missing_unit_count: 0,
          missing_unit_fields: [],
          experiment_display_id: dataset.experimentId,
          review_state: null,
          updated_at: '2026-09-01T00:00:00Z',
          archived_at: null,
        }))

      return null
    },
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Read-only analysis view (R5-STUDIO-03)', () => {
  it('does not claim the sources are up to date while the check is still running', async () => {
    sourceStatusAnswer = async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))

      return sourceStatus('current')
    }

    renderView()

    expect(await screen.findByText('Checking sources…')).toBeTruthy()
    expect(screen.queryByText('Up to date')).toBeNull()

    expect(await screen.findByText('Up to date')).toBeTruthy()
  })

  it('says the source check is unavailable when it fails, not that the analysis is current', async () => {
    sourceStatusAnswer = async () => {
      throw new Error('status unavailable')
    }

    renderView()

    expect(await screen.findByText('Source check unavailable')).toBeTruthy()
    expect(screen.queryByText('Up to date')).toBeNull()
  })

  it('reports the canonical answer once the check completes', async () => {
    sourceStatusAnswer = async () => sourceStatus('stale')
    const { unmount } = renderView()
    expect(await screen.findByText('Sources changed')).toBeTruthy()
    unmount()

    sourceStatusAnswer = async () => sourceStatus('current')
    renderView()
    expect(await screen.findByText('Up to date')).toBeTruthy()
  })

  it('sends the studio the view it is reading', async () => {
    sourceStatusAnswer = async () => sourceStatus('current')
    renderView()

    const link = await screen.findByRole('link', { name: 'Edit in studio' })
    const href = link.getAttribute('href') ?? ''
    expect(href).toContain('view=view-1')
    expect(href).toContain(`dataset=${DS}`)
  })

  it('agrees the citation verb with the count it states', async () => {
    sourceStatusAnswer = async () => ({
      ...sourceStatus('current'),
      citedByCount: 1,
    })
    const { unmount } = renderView()

    expect(
      await screen.findByText(
        /^1 record cites this analysis, so it keeps the versions it cited\./,
      ),
    ).toBeTruthy()
    unmount()

    sourceStatusAnswer = async () => ({
      ...sourceStatus('current'),
      citedByCount: 2,
    })
    renderView()
    expect(
      await screen.findByText(
        /^2 records cite this analysis, so it keeps the versions it cited\./,
      ),
    ).toBeTruthy()
  })

  it('climbs from the analysis to its dataset, experiment and project', async () => {
    sourceStatusAnswer = async () => sourceStatus('current')
    datasets = [
      {
        id: 'DS-0311',
        uuid: DS,
        projectId: 'prj-1',
        experimentId: 'EXP-0142',
      },
    ]
    renderView()
    expect(await screen.findByText('Clarification programme')).toBeTruthy()

    const hrefs = screen
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))

    expect(hrefs).toContain('/projects/prj-1')
    expect(hrefs).toContain('/experiments/EXP-0142')
    expect(hrefs).toContain(`/datasets/${DS}`)
    expect(screen.getByText('EXP-0142')).toBeTruthy()
    expect(screen.getByText('DS-0311')).toBeTruthy()
  })

  it('keeps the Analysis list as the root when the dataset is unknown', async () => {
    sourceStatusAnswer = async () => sourceStatus('current')
    renderView()
    await screen.findByText('Up to date')
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toContain('/analysis')
  })
})

const chart = (y: string, label: string) => ({
  specVersion: 1,
  type: 'line',
  datasets: [{ datasetId: DS }],
  fields: {
    x: { fieldId: '22222222-2222-4222-8222-222222222222' },
    y: { fieldId: y },
    series: null,
  },
  display: {
    axes: {
      x: { label: 'Load', scale: 'linear' },
      y: { label, scale: 'linear' },
    },
    series: [],
  },
  filters: [],
  transformations: [],
  typeParams: {},
  overlays: { errorBars: null, references: [] },
})

describe('An analysis with several charts', () => {
  beforeEach(() => {
    columns = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        label: 'Load',
        logicalType: 'decimal',
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        label: 'Step yield',
        logicalType: 'decimal',
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        label: 'Turbidity out',
        logicalType: 'decimal',
      },
    ]
    views = [
      {
        ...VIEW,
        charts: [
          chart('33333333-3333-4333-8333-333333333333', 'Step yield (%)'),
          chart('44444444-4444-4444-8444-444444444444', 'Turbidity out (NTU)'),
        ],
      },
    ]
    sourceStatusAnswer = async () => sourceStatus('current')
  })
  afterEach(() => {
    columns = []
  })

  it('stacks each chart under a numbered title', async () => {
    renderView()
    expect(await screen.findByText('1 · Step yield (%)')).toBeTruthy()
    expect(screen.getByText('2 · Turbidity out (NTU)')).toBeTruthy()
    expect(screen.getAllByRole('group', { name: /^Chart / })).toHaveLength(2)
  })

  it('offers a save as the next version only after a change', async () => {
    renderView()
    await screen.findByText('1 · Step yield (%)')
    expect(screen.queryByRole('button', { name: 'Save as v4' })).toBeNull()
    fireEvent.click(screen.getByRole('group', { name: /^Chart 2/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove this chart' }))
    const save = await screen.findByRole('button', { name: 'Save as v4' })
    fireEvent.click(save)
    await vi.waitFor(() => expect(updates).toHaveLength(1))

    expect(updates[0]?.charts).toHaveLength(1)
  })
})
