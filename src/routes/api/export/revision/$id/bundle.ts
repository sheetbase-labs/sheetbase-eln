import { createFileRoute } from '@tanstack/react-router'

import { handleRevisionSignedBundle } from '#/lib/export/routes'
import { realSessionAuthDeps } from '#/lib/request-auth'

const handler = ({
  request,
  params,
}: {
  request: Request
  params: { id: string }
}) => handleRevisionSignedBundle(request, params.id, realSessionAuthDeps)

export const Route = createFileRoute('/api/export/revision/$id/bundle')({
  server: {
    handlers: { GET: handler },
  },
})
