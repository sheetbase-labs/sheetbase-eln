import { createFileRoute } from '@tanstack/react-router'

import { handleAttachmentUpload } from '#/lib/assistant-attachments-route.server'

export const Route = createFileRoute('/api/assistant/attachments')({
  server: {
    handlers: { POST: ({ request }) => handleAttachmentUpload(request) },
  },
})
