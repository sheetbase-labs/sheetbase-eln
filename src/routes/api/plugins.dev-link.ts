import { createFileRoute } from '@tanstack/react-router'

import { handlePluginDevLink } from '#/lib/extensions/dev-link.server'

export const Route = createFileRoute('/api/plugins/dev-link')({
  server: {
    handlers: {
      GET: ({ request }) => handlePluginDevLink(request),
      POST: ({ request }) => handlePluginDevLink(request),
    },
  },
})
