import { createFileRoute } from '@tanstack/react-router'

import { handleSheetInstanceExport } from '#/lib/export/routes'
import { realSessionAuthDeps } from '#/lib/request-auth'

const handler = ({
  request,
  params,
}: {
  request: Request
  params: { id: string }
}) => handleSheetInstanceExport(request, params.id, realSessionAuthDeps)

export const Route = createFileRoute('/api/export/sheet-instance/$id')({
  server: {
    handlers: { GET: handler },
  },
})
