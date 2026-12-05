import { createFileRoute } from '@tanstack/react-router'
import {
  handlePipelineExecute,
  handlePipelineRunState,
} from '#/lib/pipeline-run-requests.server'

export const Route = createFileRoute('/api/pipelines/execute')({
  server: {
    handlers: {
      POST: ({ request }) => handlePipelineExecute(request),
      GET: ({ request }) => handlePipelineRunState(request),
    },
  },
})
