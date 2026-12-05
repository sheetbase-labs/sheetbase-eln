import { createFileRoute } from '@tanstack/react-router'

import { livenessResponse } from '#/lib/health'

export const Route = createFileRoute('/api/health/live')({
  server: {
    handlers: {
      GET: ({ request }: { request: Request }) => livenessResponse(request),
    },
  },
})
