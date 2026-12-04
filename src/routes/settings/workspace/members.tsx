import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router'
import { z } from 'zod'

export const Route = createFileRoute('/settings/workspace/members')({
  validateSearch: (search) =>
    z
      .object({ invite: z.literal('admin').optional().catch(undefined) })
      .parse(search),
  component: lazyRouteComponent(() => import('./-members-page'), 'Members'),
})
