import { createFileRoute } from '@tanstack/react-router'

import { env } from '#/env.server'
import { handleMetricsRequest } from '#/lib/metrics-endpoint'

const handler = ({ request }: { request: Request }) =>
  handleMetricsRequest(request, {
    token: env.SHEETBASE_METRICS_TOKEN,
    environment: env.SHEETBASE_ENV,
  })

export const Route = createFileRoute('/api/metrics')({
  server: {
    handlers: { GET: handler },
  },
})
