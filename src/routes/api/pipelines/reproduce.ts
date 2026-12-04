import { createFileRoute } from '@tanstack/react-router'
import { handlePipelineReproduce } from '#/lib/pipeline-run-requests.server'

export const Route = createFileRoute('/api/pipelines/reproduce')({
  server: {
    handlers: {
      POST: ({ request }) => handlePipelineReproduce(request),
    },
  },
})
