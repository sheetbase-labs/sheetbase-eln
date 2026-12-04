import { createFileRoute } from '@tanstack/react-router'

import { handlePluginReindex } from '#/lib/extensions/reindex.server'

export const Route = createFileRoute('/api/plugins/reindex')({
  server: {
    handlers: {
      POST: ({ request }) => handlePluginReindex(request),
    },
  },
})
