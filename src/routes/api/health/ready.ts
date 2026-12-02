import { createFileRoute } from '@tanstack/react-router'

import { readinessResponse, runReadinessWithWake } from '#/lib/health'

/**
 * API-006: readiness. Probes the database and PostgREST admin /ready in
 * parallel; returns 503 with a structured body if either dependency is not
 * ready (a sleeping dependency gets a few seconds to wake first, see
 * `runReadinessWithWake`). The body reports each dependency separately so an operator can see
 * which one is broken.
 */
export const Route = createFileRoute('/api/health/ready')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) =>
        readinessResponse(request, await runReadinessWithWake()),
    },
  },
})
