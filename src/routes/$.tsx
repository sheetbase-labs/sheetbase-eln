import { createFileRoute, redirect } from '@tanstack/react-router'

import { NotFound } from '#/components/shell/not-found'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/$')({
  beforeLoad: async ({ context, location }) => {
    if (!context.auth) throw redirect(signInRedirect(location))
  },
  component: NotFound,
})
