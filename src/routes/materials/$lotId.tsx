import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'

import { resolveIdentifierParam } from '#/lib/identifier-resolution'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/materials/$lotId')({
  beforeLoad: async ({ context: rootContext, params, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    await resolveIdentifierParam({
      entity: 'record',
      ref: params.lotId,
      href: location.href,
    })

    return { context }
  },
  component: lazyRouteComponent(() => import('./-lot-page'), 'LotPage'),
})
