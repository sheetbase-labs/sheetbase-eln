import { createFileRoute, redirect } from '@tanstack/react-router'

import { RegistryList } from '#/components/registry/registry-list'
import { hasCapability } from '#/lib/capability'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/registry')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: RegistryPage,
})

function RegistryPage() {
  const { context } = Route.useRouteContext()

  return (
    <RegistryList
      canWrite={hasCapability(context.workspace?.role, 'record.create')}
      canEditModels={hasCapability(context.workspace?.role, 'schema.edit')}
    />
  )
}
