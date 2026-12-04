import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  AnalysisStudio,
  AnalysisStudioHeader,
  SavedViewsPanel,
} from './-analysis-studio-page'
import type * as router from '@tanstack/react-router'
import type * as studioData from '#/lib/analysis-studio-data'

// oxlint-disable-next-line anti-slop/no-module-mocking -- The file-route factory and route API are bound to the generated route tree at build time; the studio's own tab contract is what this suite renders, with the context the shell would supply.
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof router>()

  return {
    ...actual,
    getRouteApi: () => ({
      useSearch: () => ({}),
      useRouteContext: () => ({
        context: { user: { id: 'user-1' }, workspace: { id: 'ws-1' } },
      }),
    }),
    useBlocker: () => ({}),
    useNavigate: () => vi.fn(),
    Link: ({ children, to }: { children?: React.ReactNode; to?: string }) => (
      <a href={to ?? '#'}>{children}</a>
    ),
  }
})

// oxlint-disable-next-line anti-slop/no-module-mocking -- Analysis views and dataset summaries are database reads; the doubles answer empty so the suite exercises the tab strip's keyboard contract, not the data.
vi.mock('#/lib/analysis-studio-data', async (importOriginal) => {
  const actual = await importOriginal<typeof studioData>()

  return {
    ...actual,
    analysisStudioQueryKeys: {
      views: ['analysis-views'] as const,
      datasets: ['analysis-datasets'] as const,
      view: (id: string) => ['analysis-view', id] as const,
      sourceStatus: (id: string) =>
        ['analysis-view', id, 'source-status'] as const,
      citations: (id: string) => ['analysis-view', id, 'citations'] as const,
    },
    fetchDatasetSummaries: async () => [],
    fetchAnalysisViews: async () => [],
  }
})

function renderStudio() {
  // SAFETY: `AnalysisStudio` is the studio screen this suite renders; the route declares it as the component for `/analysis`.
  const Studio = AnalysisStudio as React.ComponentType

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={client}>
      <Studio />
    </QueryClientProvider>,
  )
}

function studioTabs() {
  const list = document.querySelector('[role="tablist"]')

  if (!list) throw new Error('the studio mode switch is not a tablist')

  return Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'))
}

afterEach(() => {
  cleanup()
})

describe('Analysis Studio mode switch', () => {
  it('keeps one tab stop and moves selection with the arrow keys, Home and End', async () => {
    const user = userEvent.setup()
    renderStudio()
    const tabs = studioTabs()
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Chart builder',
      'Analyse',
      'Compare',
    ])

    expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual([
      '0',
      '-1',
      '-1',
    ])

    tabs[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tabs[1])
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
    expect(tabs[0].getAttribute('aria-selected')).toBe('false')
    expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual([
      '-1',
      '0',
      '-1',
    ])

    await user.keyboard('{End}')
    expect(document.activeElement).toBe(tabs[2])
    expect(tabs[2].getAttribute('aria-selected')).toBe('true')

    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tabs[0])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')

    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(tabs[0])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
  })
})

describe('saved views panel — Save as new (J-DAT-11)', () => {
  const panel = (selectedViewId: string | null, onSave = vi.fn()) =>
    render(
      <SavedViewsPanel
        views={[]}
        selectedViewId={selectedViewId}
        viewName="Cited analysis"
        onViewNameChange={vi.fn()}
        onLoad={vi.fn()}
        onSave={onSave}
        onDelete={vi.fn()}
        saving={false}
        canSave
      />,
    )

  it('offers Save as new beside Update once a view is loaded', async () => {
    const onSave = vi.fn()
    panel('view-1', onSave)
    const user = userEvent.setup()

    await user.click(
      screen.getByRole('button', { name: 'Save as new analysis view' }),
    )
    expect(onSave).toHaveBeenLastCalledWith(true)

    await user.click(screen.getByRole('button', { name: 'Save analysis view' }))
    expect(onSave).toHaveBeenLastCalledWith(false)
  })

  it('does not offer it for a view that has not been saved yet', () => {
    panel(null)
    expect(
      screen.queryByRole('button', { name: 'Save as new analysis view' }),
    ).toBeNull()
  })
})

describe('Analysis Studio return path (Phase 4)', () => {
  function header(returnTo?: string) {
    render(
      <AnalysisStudioHeader
        datasets={[]}
        loading={false}
        error={null}
        selectedDatasetId={null}
        onSelect={() => undefined}
        returnTo={returnTo}
      />,
    )
  }

  it('offers the way back to the page that opened the studio', () => {
    header('/experiments/e1/data/results')
    expect(
      screen
        .getByRole('link', { name: 'Back to what you were doing' })
        .getAttribute('href'),
    ).toBe('/experiments/e1/data/results')
  })

  it('offers no way back when the studio was opened directly', () => {
    header()
    expect(screen.queryByRole('link', { name: /Back to/ })).toBeNull()
  })
})
