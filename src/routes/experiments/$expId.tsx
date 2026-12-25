import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'

import { resolveIdentifierParam } from '#/lib/identifier-resolution'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/experiments/$expId')({
  beforeLoad: async ({ context: rootContext, params, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    await resolveIdentifierParam({
      entity: 'experiment',
      ref: params.expId,
      href: location.href,
    })

    return { context }
  },
  // Already its own chunk: a second split shows an empty page while it loads.
  codeSplitGroupings: [],
  component: lazyRouteComponent(
    () => import('./-experiment-page'),
    'ExperimentLayout',
  ),
})

export type { RecordLinkWire } from './-experiment-data'

export {
  experimentQueryKeys,
  experimentStatusFor,
  useExperimentLinks,
  useExperimentRecord,
} from './-experiment-data'
