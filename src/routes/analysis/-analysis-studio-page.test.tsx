import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

import {
  AnalysisStudio,
  AnalysisStudioHeader,
  SavedViewsPanel,
} from './-analysis-studio-page'

function renderInRouter(node: ReactNode) {
  const root = createRootRoute({ component: () => <>{node}</> })

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  return render(<RouterProvider router={router} />)
}

function renderStudio() {
  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/analysis/new',
    component: AnalysisStudio,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/analysis/new'] }),
    context: {
      context: { user: { id: 'user-1' }, workspace: { id: 'ws-1' } },
    },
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

async function studioTabs() {
  const list = await screen.findByRole('tablist')

  return Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'))
}

afterEach(() => {
  cleanup()
})

describe('Analysis Studio mode switch', () => {
  it('keeps one tab stop and moves selection with the arrow keys, Home and End', async () => {
    const user = userEvent.setup()
    renderStudio()
    const tabs = await studioTabs()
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
    renderInRouter(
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
      await screen.findByRole('button', {
        name: 'Save as new analysis view',
      }),
    )
    expect(onSave).toHaveBeenLastCalledWith(true)

    await user.click(
      await screen.findByRole('button', { name: 'Save analysis view' }),
    )
    expect(onSave).toHaveBeenLastCalledWith(false)
  })

  it('does not offer it for a view that has not been saved yet', async () => {
    panel(null)
    await screen.findByRole('button', { name: 'Save analysis view' })
    expect(
      screen.queryByRole('button', { name: 'Save as new analysis view' }),
    ).toBeNull()
  })
})

describe('Analysis Studio return path (Phase 4)', () => {
  function header(returnTo?: string) {
    renderInRouter(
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

  it('offers the way back to the page that opened the studio', async () => {
    header('/experiments/e1/data/results')
    expect(
      (
        await screen.findByRole('link', {
          name: 'Back to what you were doing',
        })
      ).getAttribute('href'),
    ).toBe('/experiments/e1/data/results')
  })

  it('offers no way back when the studio was opened directly', async () => {
    header()
    await screen.findByRole('heading', { name: 'Analysis Studio' })
    expect(screen.queryByRole('link', { name: /Back to/ })).toBeNull()
  })
})
