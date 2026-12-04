import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/import')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: () => <Outlet />,
})
