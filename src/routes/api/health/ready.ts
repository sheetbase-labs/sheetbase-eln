import { createFileRoute } from '@tanstack/react-router'

import { readinessResponse, runReadinessWithWake } from '#/lib/health'

export const Route = createFileRoute('/api/health/ready')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) =>
        readinessResponse(request, await runReadinessWithWake()),
    },
  },
})
