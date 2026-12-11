import { useCallback } from 'react'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

import { ShipmentsPage } from '#/components/shipments/shipments-page'
import { hasCapability } from '#/lib/capability'
import { signInRedirect } from '#/lib/sign-in-redirect'

const OPEN_NEW = z.union([z.literal(true), z.literal('true')])

export const Route = createFileRoute('/shipments')({
  validateSearch: (search): { new?: true } =>
    OPEN_NEW.safeParse(search.new).success ? { new: true } : {},
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ShipmentsRoute,
})

function ShipmentsRoute() {
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const dropNewFlag = useCallback(
    () => void navigate({ search: {}, replace: true }),
    [navigate],
  )

  return (
    <ShipmentsPage
      canWrite={hasCapability(context.workspace?.role, 'record.create')}
      autoOpen={search.new === true}
      onAutoOpened={dropNewFlag}
    />
  )
}
