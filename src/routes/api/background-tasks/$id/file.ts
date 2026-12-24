import { createFileRoute } from '@tanstack/react-router'

import { handleBackgroundExportFile } from '#/lib/background-tasks/export-file-route.server'
import { realSessionAuthDeps } from '#/lib/request-auth'

export const Route = createFileRoute('/api/background-tasks/$id/file')({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        handleBackgroundExportFile(request, params.id, realSessionAuthDeps),
    },
  },
})
