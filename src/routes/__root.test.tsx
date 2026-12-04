import { render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import type { AnyRoute } from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Route as RootRoute } from './__root'

// oxlint-disable-next-line anti-slop/no-module-mocking -- The workspace host opens the workspace's own queries; this suite is about the root route forwarding its match, so the shell around it is replaced by its children.
vi.mock('#/components/workspace/workspace-host', () => ({
  WorkspaceHost: ({ children }: { children: React.ReactNode }) => children,
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The coordinator opens an EventSource, which jsdom has no transport for; the root route only needs a provider that reports offline.
vi.mock('#/lib/live-events', () => ({
  createLiveEventCoordinator: () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    subscribe: () => () => {},
    getStatus: () => ({
      status: 'offline',
      lastAppliedSeq: 0,
      workspaceId: null,
      lastResetReason: null,
    }),
  }),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- `createServerFn` needs the server runtime (AsyncLocalStorage), which a unit test has no process for; the route only needs the handler it defines back unchanged.
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({
    handler: <T,>(fn: () => T) => fn,
  }),
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- The signed-in context is read from the request on the server; this suite drives the root route's outlet with no session.
vi.mock('#/lib/current-user', () => ({
  getCurrentContext: () => null,
}))

// oxlint-disable-next-line anti-slop/no-module-mocking -- Request headers come from the framework's server context, which a jsdom render has none of.
vi.mock('@tanstack/react-start/server', () => ({
  getRequestHeaders: () => new Headers(),
}))

afterEach(() => {
  vi.restoreAllMocks()
})

// SAFETY: `./__root` is the root file route of the generated tree; this suite

const rootRoute = RootRoute as AnyRoute

function buildRouter() {
  const child = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <p data-testid="child-marker">child-content</p>,
  })

  const router = createRouter({
    routeTree: rootRoute.addChildren([child]),
    context: { queryClient: new QueryClient(), auth: null, shellCounts: {} },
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
