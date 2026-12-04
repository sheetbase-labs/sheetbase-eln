import { createFileRoute, redirect } from '@tanstack/react-router'

import { IncidentLog } from '#/components/incidents/incident-log'
import { hasCapability } from '#/lib/capability'
import { signInRedirect } from '#/lib/sign-in-redirect'

export const Route = createFileRoute('/incidents')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: IncidentsPage,
})

function IncidentsPage() {
  const { context } = Route.useRouteContext()

  return (
    <IncidentLog
      canWrite={hasCapability(context.workspace?.role, 'record.create')}
      canEditModels={hasCapability(context.workspace?.role, 'schema.edit')}
    />
  )
}
