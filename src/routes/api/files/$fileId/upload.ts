import { createFileRoute } from '@tanstack/react-router'

import { handleUpload } from '#/lib/file-routes'
import { realSessionAuthDeps } from '#/lib/request-auth'

const handler = ({
  request,
  params,
}: {
  request: Request
  params: { fileId: string }
}) => handleUpload(request, params.fileId, realSessionAuthDeps)

export const Route = createFileRoute('/api/files/$fileId/upload')({
  server: {
    handlers: { PUT: handler },
  },
})
