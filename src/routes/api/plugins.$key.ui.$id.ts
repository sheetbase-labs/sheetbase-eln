import { createFileRoute } from '@tanstack/react-router'

import { handlePluginUiFrame } from '#/lib/extensions/ui-frame.server'

export const Route = createFileRoute('/api/plugins/$key/ui/$id')({
  server: {
    handlers: {
      GET: ({ request, params }) => handlePluginUiFrame(request, params),
    },
  },
})
