import { createFileRoute, redirect } from '@tanstack/react-router'

import { hasCapability } from '#/lib/capability'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { StudyList } from '#/features/studies/study-list'

export const Route = createFileRoute('/studies')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: StudiesPage,
})

function StudiesPage() {
  const { context } = Route.useRouteContext()

  return (
    <StudyList
      canWrite={hasCapability(context.workspace?.role, 'record.create')}
      workspaceId={context.workspace?.id ?? ''}
    />
  )
}
