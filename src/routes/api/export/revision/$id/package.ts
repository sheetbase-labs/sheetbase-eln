import { createFileRoute } from '@tanstack/react-router'

import { handleRevisionEvidencePackage } from '#/lib/export/routes'
import { realSessionAuthDeps } from '#/lib/request-auth'

const handler = ({
  request,
  params,
}: {
  request: Request
  params: { id: string }
}) => handleRevisionEvidencePackage(request, params.id, realSessionAuthDeps)

export const Route = createFileRoute('/api/export/revision/$id/package')({
  server: {
    handlers: { GET: handler },
  },
})
