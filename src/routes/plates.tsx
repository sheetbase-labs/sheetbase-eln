import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

import { PlatesPage } from '#/components/plates/plates-page'
import { hasCapability } from '#/lib/capability'
import { signInRedirect } from '#/lib/sign-in-redirect'

interface PlatesSearch {
  run?: string

  new?: true
}

const PLATES_SEARCH = z.object({
  run: z.string().min(1).optional(),
  new: z.literal(true).optional().catch(undefined),
})

export const Route = createFileRoute('/plates')({
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- TanStack Router hands validateSearch the raw URL values as Record<string, unknown>; the schema decodes every value before use.
  validateSearch: (search: Record<string, unknown>): PlatesSearch =>
    PLATES_SEARCH.catch({}).parse(search),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: PlatesRoute,
})

function PlatesRoute() {
  const { context } = Route.useRouteContext()
  const { run, new: startNew } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <PlatesPage
      canWrite={hasCapability(context.workspace?.role, 'record.create')}
      workspaceId={context.workspace?.id ?? ''}
      runId={run}
      startNew={startNew === true}
      onOpenRun={(id) => void navigate({ search: { run: id } })}
    />
  )
}
