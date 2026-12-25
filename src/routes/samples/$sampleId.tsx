import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'

import { resolveIdentifierParam } from '#/lib/identifier-resolution'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/samples/$sampleId')({
  validateSearch: (search): { withdraw?: boolean } =>
    search.withdraw === true || search.withdraw === 'true'
      ? { withdraw: true }
      : {},
  beforeLoad: async ({ context: rootContext, params, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    if (params.sampleId === 'new')
      throw redirect({ to: '/samples', search: { new: true } })
    await resolveIdentifierParam({
      entity: 'sample',
      ref: params.sampleId,
      href: location.href,
    })

    return { context }
  },
  // Already its own chunk: a second split shows an empty page while it loads.
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import('./-sample-page'), 'SampleLayout'),
})
