import { createFileRoute } from '@tanstack/react-router'
import { handleVersionFile } from '#/lib/pipeline-version-file.server'

export const Route = createFileRoute('/api/pipelines/version-file')({
  server: {
    handlers: {
      POST: ({ request }) => handleVersionFile(request),
    },
  },
})
