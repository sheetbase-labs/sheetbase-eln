import { createFileRoute } from '@tanstack/react-router'
import { handleRecordFormulas } from '#/lib/record-formula.server'

export const Route = createFileRoute('/api/record-formulas')({
  server: {
    handlers: { POST: ({ request }) => handleRecordFormulas(request) },
  },
})
