import { getRouteApi } from '@tanstack/react-router'

import { RequestsPage } from '#/components/requests/requests-page'
import { hasCapability } from '#/lib/capability'

const Route = getRouteApi('/requests')

export function RequestsRoute() {
  const { context } = Route.useRouteContext()
  const { tab = 'mine' } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <RequestsPage
      userId={context.user.id}
      canWrite={hasCapability(context.workspace?.role, 'record.create')}
      canEditModels={hasCapability(context.workspace?.role, 'schema.edit')}
      tab={tab}
      onTabChange={(next) => void navigate({ search: { tab: next } })}
    />
  )
}
