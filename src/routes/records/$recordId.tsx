import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { resolveIdentifierParam } from '#/lib/identifier-resolution'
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
    // An experiment opened as a record is handed on by the notebook route once
    // the record has loaded. Asking the server first held every study,
    // sample and sheet on a blank pane for a second or more.

    return { context }
  },
  component: RecordLayout,
})

function RecordLayout() {
  return <Outlet />
}
