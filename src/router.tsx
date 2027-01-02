import {
  createMemoryHistory,
  createRouter as createTanStackRouter,
} from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import type { RouterContext } from './routes/__root'

import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import { createRouterContext } from './integrations/tanstack-query/router-context'
import { NotFound } from '#/components/shell/not-found'
import { PaneRouteError } from '#/components/workspace/pane-error-boundary'
import { noCapabilities } from './lib/capabilities'
import { ROOT_CONTEXT_QUERY_KEY } from './lib/root-context-cache'
import { enableReadBatching } from './lib/read-batch'
import { adoptEarlyReads } from './lib/early-reads'
import { createScrollMemory } from './lib/scroll-memory'
import { installWarmStart, warmStart } from './lib/route-warm-start'

export function getRouter() {
  const inBrowser =
    typeof window !== 'undefined' && import.meta.env.MODE !== 'test'

  if (inBrowser) enableReadBatching()

  const context = {
    ...createRouterContext(),
    auth: null,
    capabilities: noCapabilities,
    shellCounts: {},
    shellPinned: [],
    shellHiddenPages: [],
    shellNotifications: [],
    themePref: 'system' as const,
    labLogo: null,
  }

  const scrollMemory = createScrollMemory()

  const router = createTanStackRouter({
    routeTree,
    context,
    scrollRestoration: scrollMemory.restores,

    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: PaneRouteError,
    defaultPreload: 'intent',

    defaultPreloadStaleTime: 30_000,
  })

  router.subscribe('onRendered', scrollMemory.rendered)

  setupRouterSsrQueryIntegration({ router, queryClient: context.queryClient })

  if (inBrowser) {
    adoptEarlyReads()
    installWarmStart(router, window.location.pathname)
  }

  const invalidate = router.invalidate.bind(router)
  router.invalidate = (...args: Parameters<typeof router.invalidate>) => {
    context.queryClient.removeQueries({ queryKey: ROOT_CONTEXT_QUERY_KEY })

    return invalidate(...args)
  }

  return router
}

export function getPaneRouter(context: RouterContext, href: string) {
  if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test')
    warmStart(new URL(href, window.location.origin).pathname)

  const history = createMemoryHistory({ initialEntries: [href] })
  history.replace(href, { __hashScrollIntoViewOptions: false })

  const router = createTanStackRouter({
    routeTree,
    history,
    context: { ...context, workspacePane: true },
    isServer: false,
    scrollRestoration: false,
    defaultHashScrollIntoView: false,
    defaultNotFoundComponent: NotFound,

    defaultErrorComponent: PaneRouteError,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 30_000,
  })

  router._scroll.n = false

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
