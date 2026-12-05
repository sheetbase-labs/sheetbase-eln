import { render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Route as RootRoute } from './__root'

class FakeEventSource {
  readyState = 0
  onopen: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  addEventListener() {}
  close() {}
}

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function buildRouter() {
  const root = createRootRoute({
    component: RootRoute.options.component,
  })

  const child = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <p data-testid="child-marker">child-content</p>,
  })

  const router = createRouter({
    routeTree: root.addChildren([child]),
    context: {
      queryClient: new QueryClient(),
      auth: null,
      shellCounts: {},
      shellPinned: [],
      shellHiddenPages: [],
      shellNotifications: [],
      themePref: 'system',
      labLogo: null,
      capabilities: {},
      workspaceHost: ({ children }: { children: React.ReactNode }) => children,
    },
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  return router
}

describe('RootRouteComponent — nested routes render through the outlet', () => {
  it('surfaces the matched child route inside the live-event provider', async () => {
    const router = buildRouter()
    const queryClient = new QueryClient()

    const { getByTestId } = render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(getByTestId('child-marker')).toBeTruthy())
    expect(getByTestId('child-marker').textContent).toBe('child-content')
  })
})

describe('root viewport', () => {
  it('keeps the installed app from zooming, so fields keep their type size', async () => {
    const head = RootRoute.options.head
    // SAFETY: the root head builder reads no match context, so an empty one stands in for it.
    const built = await head?.({} as never)
    const viewport = built?.meta?.find((m) => m?.name === 'viewport')

    expect(viewport).toBeDefined()
    expect(JSON.stringify(viewport)).toContain('maximum-scale=1')
  })
})
