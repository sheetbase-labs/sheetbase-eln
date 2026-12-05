import { createFileRoute } from '@tanstack/react-router'

import {
  handleImportFileRead,
  handleImportFileUpload,
} from '#/lib/import/server'

const handler = ({ request }: { request: Request }) =>
  request.method === 'GET'
    ? handleImportFileRead(request)
    : handleImportFileUpload(request)

export const Route = createFileRoute('/api/import/files')({
  server: {
    handlers: { GET: handler, POST: handler },
  },
})
