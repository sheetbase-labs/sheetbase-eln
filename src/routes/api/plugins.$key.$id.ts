import { createFileRoute } from '@tanstack/react-router'

import { handlePluginOperationApi } from '#/lib/extensions/api-route.server'

export const Route = createFileRoute('/api/plugins/$key/$id')({
  server: {
    handlers: {
      POST: ({ request, params }) =>
        handlePluginOperationApi(request, { key: params.key, id: params.id }),
    },
  },
})
