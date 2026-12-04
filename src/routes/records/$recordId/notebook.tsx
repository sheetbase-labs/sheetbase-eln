import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'

import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/records/$recordId/notebook')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) throw redirect(signInRedirect(location))

    return { context }
  },
  component: lazyRouteComponent(
    () => import('./-record-shell'),
    'RecordNotebookRoute',
  ),
})
