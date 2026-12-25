import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router'
import { z } from 'zod'

import type { MilestonesSearch } from './-milestones-page'

export const Route = createFileRoute('/projects/$projectId/milestones')({
  validateSearch: (search): MilestonesSearch => ({
    m: z.string().optional().catch(undefined).parse(search.m),
    scale:
      search.scale === 'week' || search.scale === 'month'
        ? search.scale
        : undefined,

    state:
      import.meta.env.PROD || search.state !== 'denied' ? undefined : 'denied',
  }),
  // Already its own chunk: a second split shows an empty page while it loads.
  codeSplitGroupings: [],
  component: lazyRouteComponent(
    () => import('./-milestones-page'),
    'Milestones',
  ),
})
