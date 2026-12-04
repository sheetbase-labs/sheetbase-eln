import { createFileRoute } from '@tanstack/react-router'

import { handleImportReview } from '#/lib/import/server'

const handler = ({ request }: { request: Request }) =>
  handleImportReview(request)

export const Route = createFileRoute('/api/import/review')({
  server: {
    handlers: { POST: handler },
  },
})
