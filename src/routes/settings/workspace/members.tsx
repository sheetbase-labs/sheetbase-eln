import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router'
import { z } from 'zod'

/** UI port (roadmap-4/ui-app3): members and roles on workspace_memberships and
 * workspace_invitations. Roles decide what people can do; the role change,
 * suspend, reinstate, remove and invite RPCs hold the rules server-side. The
 * page itself is `-members-page.tsx`, loaded when it opens: a route file that
 * exports its page cannot be split out of the code every screen downloads. */
export const Route = createFileRoute('/settings/workspace/members')({
  validateSearch: (search) =>
    z
      .object({ invite: z.literal('admin').optional().catch(undefined) })
      .parse(search),
  component: lazyRouteComponent(() => import('./-members-page'), 'Members'),
})
