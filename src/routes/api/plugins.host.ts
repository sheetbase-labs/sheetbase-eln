import { createFileRoute } from '@tanstack/react-router'

import { handlePluginHost } from '#/lib/extensions/host-route.server'

export const Route = createFileRoute('/api/plugins/host')({
  server: {
    handlers: {
      POST: ({ request }) => handlePluginHost(request),
    },
  },
})
