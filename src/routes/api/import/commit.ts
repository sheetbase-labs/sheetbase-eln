import { createFileRoute } from '@tanstack/react-router'

import { handleImportCommit } from '#/lib/import/server'

const handler = ({ request }: { request: Request }) =>
  handleImportCommit(request)

export const Route = createFileRoute('/api/import/commit')({
  server: {
    handlers: { POST: handler },
  },
})
