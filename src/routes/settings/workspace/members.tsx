import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router'
import { z } from 'zod'

export const Route = createFileRoute('/settings/workspace/members')({
  validateSearch: (search) =>
    z
      .object({ invite: z.literal('admin').optional().catch(undefined) })
      .parse(search),
  // Already its own chunk: a second split shows an empty page while it loads.
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import('./-members-page'), 'Members'),
})
