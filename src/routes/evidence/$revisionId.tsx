import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'

import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/evidence/$revisionId')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: lazyRouteComponent(
    () => import('./-evidence-page'),
    'EvidencePage',
  ),
})
