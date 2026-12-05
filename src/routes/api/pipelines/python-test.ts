import { createFileRoute } from '@tanstack/react-router'
import { handlePythonTestRun } from '#/lib/pipeline-python-test.server'

export const Route = createFileRoute('/api/pipelines/python-test')({
  server: {
    handlers: {
      POST: ({ request }) => handlePythonTestRun(request),
    },
  },
})
