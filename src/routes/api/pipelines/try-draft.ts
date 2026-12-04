import { createFileRoute } from '@tanstack/react-router'
import { handlePipelineTryDraft } from '#/lib/pipeline-run-requests.server'

export const Route = createFileRoute('/api/pipelines/try-draft')({
  server: {
    handlers: {
      POST: ({ request }) => handlePipelineTryDraft(request),
    },
  },
})
