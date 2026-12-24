import { createFileRoute } from '@tanstack/react-router'

import { handlePluginCatalogue } from '#/lib/extensions/catalogue-route.server'

export const Route = createFileRoute('/api/plugins/catalogue')({
  server: {
    handlers: {
      GET: ({ request }) => handlePluginCatalogue(request),
      POST: ({ request }) => handlePluginCatalogue(request),
    },
  },
})
