import { createFileRoute } from '@tanstack/react-router'

const handler = async ({
  request,
  params,
}: {
  request: Request
  params: { jobId: string }
}) => {
  const [{ handleRemoteJobResult }, { realJobCallbackDeps }] =
    await Promise.all([
      import('#/lib/pipeline-hpc.server'),
      import('#/lib/pipeline-hpc-deps.server'),
    ])

  return handleRemoteJobResult(request, params.jobId, realJobCallbackDeps)
}

export const Route = createFileRoute('/api/remote-jobs/$jobId/result')({
  server: { handlers: { POST: handler } },
})
