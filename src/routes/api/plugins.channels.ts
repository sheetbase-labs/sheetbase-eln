import { createFileRoute } from '@tanstack/react-router'

import { handleChannels } from '#/lib/extensions/channels-route.server'

export const Route = createFileRoute('/api/plugins/channels')({
  server: {
    handlers: {
      GET: ({ request }) => handleChannels(request),
      POST: ({ request }) => handleChannels(request),
    },
  },
})
