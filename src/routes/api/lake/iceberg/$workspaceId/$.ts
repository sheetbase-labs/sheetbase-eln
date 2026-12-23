import { createFileRoute } from '@tanstack/react-router'

const handler = async ({
  request,
  params,
}: {
  request: Request
  params: { workspaceId: string; _splat?: string }
}) => {
  const { handleIcebergCatalogue, realIcebergDeps } =
    await import('#/lib/lake/iceberg-catalogue.server')

  return handleIcebergCatalogue(
    request,
    params.workspaceId,
    params._splat ?? '',
    realIcebergDeps(),
  )
}

export const Route = createFileRoute('/api/lake/iceberg/$workspaceId/$')({
  server: {
    handlers: {
      GET: handler,
      HEAD: handler,
      POST: handler,
      PUT: handler,
      DELETE: handler,
    },
  },
})
