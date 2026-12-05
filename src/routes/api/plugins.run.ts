import { createFileRoute } from '@tanstack/react-router'

import { handleExtensionRun } from '#/lib/extensions/run-route.server'

export const Route = createFileRoute('/api/plugins/run')({
  server: {
    handlers: {
      POST: ({ request }) => handleExtensionRun(request),
    },
  },
})
