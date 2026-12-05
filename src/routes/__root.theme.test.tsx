import { renderToString } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { noCapabilities } from '#/lib/capabilities'
import { Route as RootRoute } from './__root'
import type { ThemePref } from '#/lib/theme-cookie'

const rootComponent = RootRoute.options.component

const shellComponentSchema = z.custom<
  ({ children }: { children: React.ReactNode }) => React.ReactNode
>((value) => value instanceof Function)

if (!rootComponent || !('shellComponent' in RootRoute.options))
  throw new Error('the root route has no component or shell')

const rootShell = shellComponentSchema.parse(RootRoute.options.shellComponent)

async function renderRootHtml(themePref: ThemePref): Promise<string> {
  const root = createRootRoute({
    component: rootComponent,
    shellComponent: rootShell,
  })

  const child = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => null,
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
      themePref,
      labLogo: null,
      capabilities: noCapabilities,
      showDevtools: false,
      workspaceHost: ({ children }: { children: React.ReactNode }) => children,
    },
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  return renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('root document theme class', () => {
  it('emits the dark class when the cookie says dark', async () => {
    const html = await renderRootHtml('dark')
    expect(html).toMatch(/<html[^>]*class="dark"/)
    expect(html).toContain('data-theme-pref="dark"')
  })

  it('leaves the class off for the system preference', async () => {
    const html = await renderRootHtml('system')
    expect(html).toMatch(/<html(?![^>]*class="dark")/)
    expect(html).toContain('data-theme-pref="system"')
  })

  it('leaves the class off for the light preference', async () => {
    const html = await renderRootHtml('light')
    expect(html).toMatch(/<html(?![^>]*class="dark")/)
    expect(html).toContain('data-theme-pref="light"')
  })
})
