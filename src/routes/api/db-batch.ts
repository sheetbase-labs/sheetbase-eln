import { createFileRoute } from '@tanstack/react-router'

import { dbProxyDeps } from '#/lib/db-proxy-deps.server'
import { handleBatchRequest } from '#/lib/postgrest-batch'

export const Route = createFileRoute('/api/db-batch')({
  server: {
    handlers: {
      POST: ({ request }: { request: Request }) =>
        handleBatchRequest(request, dbProxyDeps),
    },
  },
})
