import { createFileRoute } from '@tanstack/react-router'
import { handlePipelineManifest } from '#/lib/pipeline-run-requests.server'

export const Route = createFileRoute('/api/pipelines/manifest')({
  server: {
    handlers: {
      GET: ({ request }) => handlePipelineManifest(request),
    },
  },
})
