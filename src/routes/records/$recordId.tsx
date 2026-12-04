import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import {
  redirectExperimentRecord,
  resolveIdentifierParam,
} from '#/lib/identifier-resolution'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/records/$recordId')({
  beforeLoad: async ({ context: rootContext, params, location }) => {
    const context = rootContext.auth

    if (!context) throw redirect(signInRedirect(location))
    await resolveIdentifierParam({
      entity: 'record',
      ref: params.recordId,
      href: location.href,
    })
    await redirectExperimentRecord({
      ref: params.recordId,
      pathname: location.pathname,
      search: location.searchStr,
      hash: location.hash ? `#${location.hash.replace(/^#/, '')}` : '',
    })

    return { context }
  },
  component: RecordLayout,
})

function RecordLayout() {
  return <Outlet />
}
