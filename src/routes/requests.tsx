import { filterSearch } from '#/lib/list-filter'
import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'

import { signInRedirect } from '#/lib/sign-in-redirect'

interface RequestsSearch {
  tab?: 'mine' | 'triage' | 'all'
}

export const Route = createFileRoute('/requests')({
  validateSearch: (search): RequestsSearch => ({
    tab:
      search.tab === 'triage' || search.tab === 'all' || search.tab === 'mine'
        ? search.tab
        : undefined,
    ...filterSearch(search.filter),
  }),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  // Already its own chunk: a second split shows an empty page while it loads.
  codeSplitGroupings: [],
  component: lazyRouteComponent(
    () => import('./-requests-route'),
    'RequestsRoute',
  ),
})
