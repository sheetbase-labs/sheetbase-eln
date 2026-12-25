import { cleanup, render as renderRaw, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  AnalysisStudioHeader,
  DataTableAlternative,
  EmptyAnalysisState,
  ExportPanel,
  SavedViewsPanel,
} from './analysis/-analysis-studio-page'
import { ChartConfigurator } from '#/components/viz/chart-configurator'
import { CHART_SPEC_VERSION } from '#/lib/chart-spec'
import type { ChartSpec } from '#/lib/chart-spec'

import { DEFAULT_EXPORT_SETTINGS } from '#/lib/analysis-studio-data'
import type { AnalysisViewWire } from '#/lib/analysis-studio-data'
import type { CanonicalDatasetSource } from '#/lib/chart-data'
import * as downloads from '#/lib/download'

interface SpecSink {
  spec: ChartSpec | null
}

async function render(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={client}>{ui}</QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  return renderRaw(<RouterProvider router={router} />)
}

afterEach(cleanup)

function source(
  overrides: Partial<CanonicalDatasetSource> = {},
): CanonicalDatasetSource {
  const column = (id: string, label: string, logicalType = 'decimal') => ({
    id,
    label,
    logicalType,
  })

  return {
    datasetId: '11111111-1111-1111-8111-111111111111',
    name: 'Stability',
    workspaceId: '00000000-0000-4000-8000-00000000ffff',
    schemaVersionId: '00000000-0000-4000-8000-00000000fffe',
    schemaVersionNumber: 1,
    revision: 1,
    columns: [
      column('aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa01', 'Time (h)'),
      column('aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa02', 'pH'),
      column('aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa03', 'Buffer', 'category'),
      column('aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa04', 'pH SD'),
    ],
    ...overrides,
  }
}

function spec(overrides: Partial<ChartSpec> = {}): ChartSpec {
  return {
    specVersion: CHART_SPEC_VERSION,
    type: 'scatter',
    datasets: [{ datasetId: '11111111-1111-1111-8111-111111111111' }],
    fields: {
      x: {
        fieldId: 'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa01',
      },
      y: { fieldId: 'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa02' },
      series: {
        fieldId: 'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa03',
      },
      color: null,
      size: null,
      facet: null,
    },
    filters: [],
    transformations: [],
    typeParams: {},
    display: {
      axes: {
        x: { label: 'Time (h)', scale: 'linear' },
        y: { label: 'pH', scale: 'linear' },
      },
      series: [{ identifier: 'all', label: 'all', color: '#006EDC' }],
      legend: { visible: true },
    },
    overlays: { errorBars: null },
    ...overrides,
  }
}

describe('AnalysisStudioHeader', () => {
  it('renders a skeleton while loading', async () => {
    await render(
      <AnalysisStudioHeader
        datasets={[]}
        loading
        error={null}
        selectedDatasetId={null}
        onSelect={() => {}}
      />,
    )
    expect(screen.getByText('Analysis Studio')).toBeTruthy()
    expect(screen.queryByLabelText('Select data source')).toBeNull()
  })

  it('leaves a failed read to the page below, and offers no empty picker', async () => {
    await render(
      <AnalysisStudioHeader
        datasets={[]}
        loading={false}
        error={new Error('boom')}
        selectedDatasetId={null}
        onSelect={() => {}}
      />,
    )
    expect(screen.getByText('Analysis Studio')).toBeTruthy()
    expect(screen.queryByLabelText('Select data source')).toBeNull()
  })

  it('renders a populated data-source selector', async () => {
    const t = source()
    // SAFETY: the header reads only the id, name and lifecycle of each dataset; the rest of the wire row is unread here.
    await render(
      <AnalysisStudioHeader
        datasets={[
          {
            id: t.datasetId,
            name: t.name,
            lifecycle: 'active',
          } as never,
        ]}
        loading={false}
        error={null}
        selectedDatasetId={t.datasetId}
        onSelect={() => {}}
      />,
    )
    const select = screen.getByLabelText('Select data source')
    expect(select.textContent).toContain(t.name)
  })
})

describe('ChartConfigurator', () => {
  it('renders chart-type, axis, grouping and overlay controls', async () => {
    await render(
      <ChartConfigurator
        source={source()}
        spec={spec()}
        onSpecChange={() => {}}
      />,
    )
    expect(screen.getByLabelText('Chart type')).toBeTruthy()
    expect(screen.getByLabelText('X axis field')).toBeTruthy()
    expect(screen.getByLabelText('Y axis field')).toBeTruthy()
    expect(screen.getByLabelText('Group by')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /Summarise/ }))
    await userEvent.click(
      screen.getByRole('button', { name: /Lines and bands/ }),
    )
    expect(screen.getByLabelText('Aggregation function')).toBeTruthy()
    expect(screen.getByLabelText('Normalisation method')).toBeTruthy()
    expect(screen.getByLabelText('Error bar column')).toBeTruthy()
    expect(screen.queryByLabelText('Colour by')).toBeNull()
    expect(
      screen
        .getByLabelText<HTMLSelectElement>('X axis field')
        .querySelector('option[value="aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa03"]'),
    ).toBeNull()
  })

  it('changes the chart type from the named picker', async () => {
    const changed: SpecSink = { spec: null }
    await render(
      <ChartConfigurator
        source={source()}
        spec={spec()}
        onSpecChange={(s) => {
          changed.spec = s
        }}
      />,
    )
    await userEvent.selectOptions(screen.getByLabelText('Chart type'), 'Bar')
    expect(changed.spec?.type).toBe('bar')
  })

  it('adds an aggregation transformation', async () => {
    const changed: SpecSink = { spec: null }
    await render(
      <ChartConfigurator
        source={source()}
        spec={spec()}
        onSpecChange={(s) => {
          changed.spec = s
        }}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /Summarise/ }))
    await userEvent.selectOptions(
      screen.getByLabelText('Aggregation function'),
      'mean',
    )
    expect(
      changed.spec?.transformations.some((t) => t.kind === 'aggregate'),
    ).toBe(true)
  })

  it('uses only an explicit uncertainty column for error bars', async () => {
    const changed: SpecSink = { spec: null }
    await render(
      <ChartConfigurator
        source={source()}
        spec={spec()}
        onSpecChange={(s) => {
          changed.spec = s
        }}
      />,
    )
    await userEvent.click(
      screen.getByRole('button', { name: /Lines and bands/ }),
    )
    await userEvent.click(screen.getByLabelText('Error bar column'))
    await userEvent.click(await screen.findByRole('option', { name: 'pH SD' }))
    expect(changed.spec?.overlays.errorBars).not.toBeNull()
    expect(changed.spec?.overlays.errorBars?.fieldId).toBe(
      'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa04',
    )
    expect(changed.spec?.overlays.errorBars?.basis).toBe('custom')
  })

  it('rebinds transformations when the Y-axis changes', async () => {
    const changed: SpecSink = { spec: null }
    await render(
      <ChartConfigurator
        source={source()}
        spec={spec({
          transformations: [
            {
              kind: 'normalise',
              params: { method: 'z_score', yField: 'ph' },
            },
          ],
        })}
        onSpecChange={(nextSpec) => {
          changed.spec = nextSpec
        }}
      />,
    )

    await userEvent.click(screen.getByLabelText('Y axis field'))
    await userEvent.click(await screen.findByRole('option', { name: 'pH SD' }))

    expect(changed.spec?.transformations[0]?.params.yField).toBe(
      'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa04',
    )
  })
})

function view(overrides: Partial<AnalysisViewWire> = {}): AnalysisViewWire {
  return {
    id: 'v-1',
    workspace_id: 'ws-1',
    owner_user_id: 'u-1',
    name: 'pH over time',
    display_id: null,
    version: 1,
    charts: [spec()],
    source_revisions: [
      {
        datasetId: '11111111-1111-1111-8111-111111111111',
        schemaVersionNumber: 1,
        revision: 1,
      },
    ],
    export_settings: null,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('SavedViewsPanel', () => {
  it('renders the empty state when there are no views', async () => {
    await render(
      <SavedViewsPanel
        views={[]}
        selectedViewId={null}
        viewName=""
        onViewNameChange={() => {}}
        onLoad={() => {}}
        onSave={() => {}}
        onDelete={() => {}}
        saving={false}
        canSave={false}
      />,
    )
    expect(screen.getByText('No saved views yet')).toBeTruthy()
  })

  it('lists saved views and loads one on click', async () => {
    const v = view()
    let loaded: AnalysisViewWire | null = null
    await render(
      <SavedViewsPanel
        views={[v]}
        selectedViewId={null}
        viewName=""
        onViewNameChange={() => {}}
        onLoad={(vw) => {
          loaded = vw
        }}
        onSave={() => {}}
        onDelete={() => {}}
        saving={false}
        canSave={true}
      />,
    )
    await userEvent.click(screen.getByLabelText(`Load view ${v.name}`))
    expect(loaded).not.toBeNull()
  })

  it('disables save when the name is empty', async () => {
    await render(
      <SavedViewsPanel
        views={[]}
        selectedViewId={null}
        viewName=""
        onViewNameChange={() => {}}
        onLoad={() => {}}
        onSave={() => {}}
        onDelete={() => {}}
        saving={false}
        canSave={false}
      />,
    )
    expect(
      screen.getByLabelText('Save analysis view').matches('[disabled]'),
    ).toBe(true)
  })
})

describe('ExportPanel', () => {
  it('renders format, theme, dimensions and provenance controls', async () => {
    await render(
      <ExportPanel
        chartRoot={{ current: null }}
        spec={spec()}
        mode="chart"
        settings={DEFAULT_EXPORT_SETTINGS}
        onSettingsChange={() => {}}
        sources={[source()]}
        viewName="Test"
        selectedViewId={null}
        views={[]}
        user={{ id: 'u-1', name: 'Alice' }}
        workspaceId="ws-1"
        materialised={{
          state: { kind: 'ok' },
          columns: [],
          rows: [],
          series: [],
          xLabel: 'x',
          yLabel: 'y',
          xUnit: undefined,
          droppedPoints: 0,
          yUnit: undefined,
        }}
      />,
    )
    expect(
      screen.getByLabelText<HTMLSelectElement>('Export format').value,
    ).toBe('png')
    expect(screen.getByLabelText('Export theme')).toBeTruthy()
    expect(screen.getByLabelText('Export width')).toBeTruthy()
    expect(screen.getByLabelText('Export height')).toBeTruthy()
    expect(
      screen
        .getByRole('button', { name: /Export PNG/ })
        .hasAttribute('disabled'),
    ).toBe(false)
  })

  it('states why export is unavailable outside the Chart builder', async () => {
    await render(
      <ExportPanel
        chartRoot={{ current: null }}
        spec={spec()}
        mode="compare"
        settings={DEFAULT_EXPORT_SETTINGS}
        onSettingsChange={() => {}}
        sources={[source()]}
        viewName="Test"
        selectedViewId={null}
        views={[]}
        user={{ id: 'u-1', name: 'Alice' }}
        workspaceId="ws-1"
        materialised={{
          state: { kind: 'ok' },
          columns: [],
          rows: [],
          series: [],
          xLabel: 'x',
          yLabel: 'y',
          xUnit: undefined,
          droppedPoints: 0,
          yUnit: undefined,
        }}
      />,
    )
    expect(screen.getByText('Export uses the Chart builder')).toBeTruthy()
    expect(
      screen
        .getByRole('button', { name: /Export PNG/ })
        .hasAttribute('disabled'),
    ).toBe(true)
  })

  it('exports the owning preview when another pane has an earlier chart', async () => {
    const download = vi
      .spyOn(downloads, 'downloadTextFile')
      .mockImplementation(() => {})

    const chartRoot = createRef<HTMLDivElement>()
    await render(
      <>
        <div data-analysis-chart>
          <svg xmlns="http://www.w3.org/2000/svg">
            <text>Other pane figure</text>
          </svg>
        </div>
        <div ref={chartRoot}>
          <div data-analysis-chart />
        </div>
        <ExportPanel
          chartRoot={chartRoot}
          spec={spec()}
          mode="chart"
          settings={{ ...DEFAULT_EXPORT_SETTINGS, format: 'svg' }}
          onSettingsChange={() => {}}
          sources={[source()]}
          viewName="Owned figure"
          selectedViewId={null}
          views={[]}
          user={{ id: 'u-1', name: 'Alice' }}
          workspaceId="ws-1"
          materialised={{
            state: { kind: 'ok' },
            columns: [],
            rows: [],
            series: [],
            xLabel: 'x',
            yLabel: 'y',
            xUnit: undefined,
            yUnit: undefined,
            droppedPoints: 0,
          }}
        />
      </>,
    )
    const preview = chartRoot.current?.querySelector('[data-analysis-chart]')

    if (!preview) throw new Error('Missing test preview')

    preview.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg"><text>Own pane figure</text></svg>'
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: /Export SVG/ }))

    try {
      const output = download.mock.calls[0]?.[1]
      expect(output).toContain('Own pane figure')
      expect(output).not.toContain('Other pane figure')
    } finally {
      download.mockRestore()
    }
  })
})

describe('DataTableAlternative', () => {
  it('renders a loading skeleton while data loads', async () => {
    // SAFETY: a loading table renders its skeleton before it reads any materialised chart, so no value is needed here.
    const { container } = await render(
      <DataTableAlternative
        materialised={null as never}
        loading
        datasetId="d-1"
      />,
    )

    expect(container.querySelector('.bg-skeleton')).toBeTruthy()
  })

  it('renders a no-data message for a non-ok state', async () => {
    await render(
      <DataTableAlternative
        materialised={{
          state: { kind: 'missing_field', fields: ['y'] },
          columns: [],
          rows: [],
          series: [],
          xLabel: 'x',
          yLabel: 'y',
          xUnit: undefined,
          droppedPoints: 0,
          yUnit: undefined,
        }}
        loading={false}
        datasetId="d-1"
      />,
    )
    expect(
      screen.getByText('No plottable data table for the current state.'),
    ).toBeTruthy()
  })

  it('renders the data table with rows for an ok state', async () => {
    await render(
      <DataTableAlternative
        materialised={{
          state: { kind: 'ok' },
          columns: [],
          rows: [],
          series: [
            {
              identifier: 'HEPES',
              label: 'HEPES',
              color: '#006EDC',
              points: [
                { x: 0, y: 7, yError: 0.1, label: 'HEPES' },
                { x: 24, y: 6.8, yError: 0.2, label: 'HEPES' },
              ],
            },
          ],
          xLabel: 'Time (h)',
          yLabel: 'pH',
          xUnit: undefined,
          droppedPoints: 0,
          yUnit: undefined,
        }}
        loading={false}
        datasetId="d-1"
      />,
    )
    expect(screen.getByText('Data preview')).toBeTruthy()
    expect(screen.getByText('First 2 rows')).toBeTruthy()
    expect(screen.getByLabelText('Chart data table')).toBeTruthy()
  })

  it('links the preview to the dataset grid and downloads the shown rows', async () => {
    const createObjectURL = vi.fn(() => 'blob:preview')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    await render(
      <DataTableAlternative
        materialised={{
          state: { kind: 'ok' },
          columns: [{ id: 'f-ph', label: 'pH', logicalType: 'decimal' }],
          rows: [{ 'f-ph': 7.2 }],
          series: [],
          xLabel: 'x',
          yLabel: 'pH',
          xUnit: undefined,
          droppedPoints: 0,
          yUnit: undefined,
        }}
        loading={false}
        datasetId="d-1"
      />,
    )
    const open = screen.getByText('Open in data table').closest('a')
    expect(open?.getAttribute('href')).toBe('/datasets/d-1/rows')
    expect(createObjectURL).not.toHaveBeenCalled()
    screen.getByLabelText('Download data preview').click()
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})

describe('EmptyAnalysisState', () => {
  it('renders an error alert on failure', async () => {
    await render(
      <EmptyAnalysisState
        loading={false}
        error={new Error('boom')}
        onRetry={() => {}}
      />,
    )
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('renders a friendly empty message when idle', async () => {
    await render(
      <EmptyAnalysisState loading={false} error={null} onRetry={() => {}} />,
    )
    expect(screen.getByText(/Create a dataset first/i)).toBeTruthy()
  })
})

describe('AnalysisStudioHeader reflows at 400 % zoom (QA4-zoom-studio)', () => {
  it('shrinks and wraps rather than holding its max-content width', async () => {
    const t = source()
    // SAFETY: the header reads only the id, name and lifecycle of each dataset; the rest of the wire row is unread here.
    await render(
      <AnalysisStudioHeader
        datasets={[
          { id: t.datasetId, name: t.name, lifecycle: 'active' } as never,
        ]}
        loading={false}
        error={null}
        selectedDatasetId={t.datasetId}
        onSelect={() => {}}
      />,
    )

    const header = screen.getByText('Analysis Studio').closest('header')
    expect(header).not.toBeNull()
    const actions = header!.querySelector('[data-page-actions]')
    expect(actions!.className).toContain('flex-wrap')
    expect(header!.className).not.toContain('shrink-0')
    expect(screen.getByLabelText('Select data source')).toBeTruthy()
  })
})
