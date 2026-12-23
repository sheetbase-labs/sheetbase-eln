import { createFileRoute } from '@tanstack/react-router'

import { handleRevisionAnalysisResults } from '#/lib/revision-analysis-results.server'

export const Route = createFileRoute('/api/revision-analysis-results')({
  server: {
    handlers: {
      POST: ({ request }) => handleRevisionAnalysisResults(request),
    },
  },
})
