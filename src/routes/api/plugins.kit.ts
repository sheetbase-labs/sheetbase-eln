import { createFileRoute } from '@tanstack/react-router'

import { handlePluginKit } from '#/lib/extensions/kit.server'

export const Route = createFileRoute('/api/plugins/kit')({
  server: {
    handlers: {
      GET: ({ request }) => handlePluginKit(request),
    },
  },
})
