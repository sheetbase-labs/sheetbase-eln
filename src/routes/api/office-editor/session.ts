import { createFileRoute } from '@tanstack/react-router'

import { handleEditorSession } from '#/lib/office-editor-routes'
import { realSessionAuthDeps } from '#/lib/request-auth'

export const Route = createFileRoute('/api/office-editor/session')({
  server: {
    handlers: {
      POST: ({ request }) => handleEditorSession(request, realSessionAuthDeps),
    },
  },
})
