import { createFileRoute } from '@tanstack/react-router'

import { handlePluginTrust } from '#/lib/extensions/trust-route.server'

export const Route = createFileRoute('/api/plugins/trust')({
  server: {
    handlers: { GET: ({ request }) => handlePluginTrust(request) },
  },
})
