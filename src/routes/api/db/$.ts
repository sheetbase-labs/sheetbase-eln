import { createFileRoute } from '@tanstack/react-router'

import { dbProxyDeps } from '#/lib/db-proxy-deps.server'
import { handleProxyRequest } from '#/lib/postgrest-proxy'

const handler = ({
  request,
  params,
}: {
  request: Request
  params: { _splat?: string }
}) => handleProxyRequest(request, params._splat ?? '', dbProxyDeps)

export const Route = createFileRoute('/api/db/$')({
  server: {
    handlers: {
      GET: handler,
      POST: handler,
      PATCH: handler,
      DELETE: handler,
    },
  },
})
