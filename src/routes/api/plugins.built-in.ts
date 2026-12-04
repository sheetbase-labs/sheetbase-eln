import { createFileRoute } from '@tanstack/react-router'

import { handleBuiltInPlugins } from '#/lib/extensions/built-in-route.server'

export const Route = createFileRoute('/api/plugins/built-in')({
  server: {
    handlers: { POST: ({ request }) => handleBuiltInPlugins(request) },
  },
})
