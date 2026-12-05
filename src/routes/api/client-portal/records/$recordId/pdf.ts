import { createFileRoute } from '@tanstack/react-router'

async function handle({
  request,
  params,
}: {
  request: Request
  params: { recordId: string }
}): Promise<Response> {
  const { handleClientPortalRecordPdf, realClientPortalPdfDeps } =
    await import('#/lib/client-portal-pdf-route.server')

  return handleClientPortalRecordPdf(
    request,
    params.recordId,
    realClientPortalPdfDeps(),
  )
}

export const Route = createFileRoute(
  '/api/client-portal/records/$recordId/pdf',
)({
  server: {
    handlers: { GET: handle },
  },
})
