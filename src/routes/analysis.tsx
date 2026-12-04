import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/analysis')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) throw redirect(signInRedirect(location))

    return { context }
  },
  component: AnalysisLayout,
})

function AnalysisLayout() {
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <Outlet />
    </div>
  )
}
