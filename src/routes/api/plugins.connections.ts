import { createFileRoute } from '@tanstack/react-router'

import { handlePluginConnections } from '#/lib/extensions/connections-route.server'

export const Route = createFileRoute('/api/plugins/connections')({
  server: {
    handlers: {
      GET: ({ request }) => handlePluginConnections(request),
      POST: ({ request }) => handlePluginConnections(request),
    },
  },
})
