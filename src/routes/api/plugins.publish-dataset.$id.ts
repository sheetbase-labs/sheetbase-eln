import { createFileRoute } from '@tanstack/react-router'

import { handleDatasetPublish } from '#/lib/extensions/dataset-publish.server'

export const Route = createFileRoute('/api/plugins/publish-dataset/$id')({
  server: {
    handlers: {
      POST: ({ request, params }) => handleDatasetPublish(request, params.id),
    },
  },
})
