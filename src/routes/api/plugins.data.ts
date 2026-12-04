import { createFileRoute } from '@tanstack/react-router'

import { handleExtensionData } from '#/lib/extensions/data-route.server'

export const Route = createFileRoute('/api/plugins/data')({
  server: {
    handlers: {
      POST: ({ request }) => handleExtensionData(request),
    },
  },
})
