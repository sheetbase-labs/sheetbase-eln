import { createFileRoute } from '@tanstack/react-router'

import { handlePluginRuntime } from '#/lib/extensions/runtime-settings-route.server'

export const Route = createFileRoute('/api/plugins/runtime')({
  server: {
    handlers: {
      GET: ({ request }) => handlePluginRuntime(request),
      POST: ({ request }) => handlePluginRuntime(request),
    },
  },
})
