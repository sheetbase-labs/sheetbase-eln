import { createFileRoute } from '@tanstack/react-router'

import { handleDownload } from '#/lib/file-routes'
import { realSessionAuthDeps } from '#/lib/request-auth'

const handler = ({
  request,
  params,
}: {
  request: Request
  params: { fileId: string }
}) => handleDownload(request, params.fileId, realSessionAuthDeps)

export const Route = createFileRoute('/api/files/$fileId/download')({
  server: {
    handlers: { GET: handler },
  },
})
