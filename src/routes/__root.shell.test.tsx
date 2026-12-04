import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import type { AnyRoute } from '@tanstack/react-router'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { noCapabilities } from '#/lib/capabilities'
import { Route as RootRoute } from './__root'

vi.mock('@tanstack/react-devtools', () => ({ TanStackDevtools: () => null }))

vi.mock('@tanstack/react-router-devtools', () => ({
  TanStackRouterDevtoolsPanel: () => null,
}))

vi.mock('../integrations/tanstack-query/devtools', () => ({
  default: () => null,
}))

vi.mock('#/components/workspace/workspace-host', () => ({
  WorkspaceHost: ({ children }: { children: React.ReactNode }) => children,
}))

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

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({
    handler: <T,>(fn: () => T) => fn,
  }),
}))

vi.mock('#/lib/current-user', () => ({ getCurrentContext: () => null }))

vi.mock('@tanstack/react-start/server', () => ({
  getRequestHeaders: () => new Headers(),
}))

vi.mock('#/components/shell/app-shell', () => ({
  AppShell: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="v3-shell">{children}</div>
  ),
}))

vi.mock('../components/shell', () => ({
  ShellProvider: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="legacy-shell">{children}</div>
  ),
}))

afterEach(cleanup)

function Leaf() {
  return <p data-testid="leaf">leaf</p>
}

function buildRouter(idTemplate: string) {
  const segments = idTemplate.split('/').filter(Boolean)
  const chain: AnyRoute[] = []
  let parent: AnyRoute = RootRoute
  segments.forEach((segment, index) => {
    const routeParent = parent

    const route = createRoute({
      getParentRoute: () => routeParent,
      path: `/${segment}`,
      component: index === segments.length - 1 ? Leaf : () => <Outlet />,
    })

    chain.push(route)
    parent = route
  })

  let tree = chain[chain.length - 1]

  for (let index = chain.length - 2; index >= 0; index -= 1) {
    tree = chain[index].addChildren([tree])
  }

  return createRouter({
    routeTree: RootRoute.addChildren([tree]),
    context: {
      queryClient: new QueryClient(),
      auth: null,
      shellCounts: {},
      shellPinned: [],
      shellHiddenPages: [],
      shellNotifications: [],
      themePref: 'system' as const,
      labLogo: null,
      capabilities: noCapabilities,
    },
    history: createMemoryHistory({
      initialEntries: [idTemplate.replace(/\$[^/]+/g, 'x')],
    }),
  })
}

async function renderRoute(idTemplate: string) {
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={buildRouter(idTemplate)} />
    </QueryClientProvider>,
  )

  await waitFor(() => expect(view.queryByTestId('leaf')).toBeTruthy())

  return view
}

describe('R5-SHELL-01 — the adopted shell is the default', () => {
  it('wraps the project files tab in the v3 shell', async () => {
    const view = await renderRoute('/projects/$projectId/files')
    expect(view.queryByTestId('v3-shell')).toBeTruthy()
    expect(view.queryByTestId('legacy-shell')).toBeNull()
  })

  it('wraps the signed-revision evidence view in the v3 shell', async () => {
    const view = await renderRoute('/records/$recordId/evidence/$revisionId')
    expect(view.queryByTestId('v3-shell')).toBeTruthy()
    expect(view.queryByTestId('legacy-shell')).toBeNull()
  })

  it('wraps a route that appears in no list at all in the v3 shell', async () => {
    const view = await renderRoute('/reports/$reportId')
    expect(view.queryByTestId('v3-shell')).toBeTruthy()
    expect(view.queryByTestId('legacy-shell')).toBeNull()
  })

  it('keeps the route content inside the shell wrapper', async () => {
    const view = await renderRoute('/projects/$projectId/files')
    const shell = view.getByTestId('v3-shell')
    expect(shell.contains(view.getByTestId('leaf'))).toBe(true)
  })
})

describe('R5-SHELL-01 — recorded internal reference routes keep the legacy shell', () => {
  it.each([
    '/docs/$name',
    '/foundations',
    '/r/$identifier',
    '/sheetbase-components',
  ])('%s', async (idTemplate) => {
    const view = await renderRoute(idTemplate)
    expect(view.queryByTestId('legacy-shell')).toBeTruthy()
    expect(view.queryByTestId('v3-shell')).toBeNull()
  })
})

describe('R5-SHELL-01 — routes with their own chrome render bare', () => {
  it.each([
    '/client-portal',
    '/sign-in',
    '/sign-in_/two-factor',
    '/accept-invitation',
  ])('%s', async (idTemplate) => {
    const view = await renderRoute(idTemplate)
    expect(view.queryByTestId('v3-shell')).toBeNull()
    expect(view.queryByTestId('legacy-shell')).toBeNull()
    expect(view.queryByTestId('leaf')).toBeTruthy()
  })
})
