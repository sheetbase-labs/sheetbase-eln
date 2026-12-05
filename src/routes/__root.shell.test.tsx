import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import type { AnyRoute } from '@tanstack/react-router'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { noCapabilities } from '#/lib/capabilities'
import { Route as RootRoute } from './__root'
import type { RouterContext } from './__root'

class FakeEventSource {
  readyState = 0
  onopen: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  addEventListener() {}
  close() {}
}

vi.stubGlobal('EventSource', FakeEventSource)

const rootComponent = RootRoute.options.component

if (!rootComponent) throw new Error('the root route has no component')

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Leaf() {
  return <p data-testid="leaf">leaf</p>
}

function context(): RouterContext {
  return {
    queryClient: new QueryClient(),
    auth: null,
    shellCounts: {},
    shellPinned: [],
    shellHiddenPages: [],
    shellNotifications: [],
    themePref: 'system',
    labLogo: null,
    capabilities: noCapabilities,
    showDevtools: false,
    appShell: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="v3-shell">{children}</div>
    ),
    legacyShell: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="legacy-shell">{children}</div>
    ),
    workspaceHost: ({ children }: { children: React.ReactNode }) => children,
  }
}

function buildRouter(idTemplate: string) {
  const root = createRootRoute({ component: rootComponent })
  const segments = idTemplate.split('/').filter(Boolean)
  const chain: AnyRoute[] = []
  let parent: AnyRoute = root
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
    routeTree: root.addChildren([tree]),
    context: context(),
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
