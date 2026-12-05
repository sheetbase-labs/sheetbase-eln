import { createFileRoute } from '@tanstack/react-router'

const handler = async ({
  request,
  params,
}: {
  request: Request
  params: { jobId: string }
}) => {
  const [{ handleRemoteJobInput }, { realJobCallbackDeps }] = await Promise.all(
    [
      import('#/lib/pipeline-hpc.server'),
      import('#/lib/pipeline-hpc-deps.server'),
    ],
  )

  return handleRemoteJobInput(request, params.jobId, realJobCallbackDeps)
}

export const Route = createFileRoute('/api/remote-jobs/$jobId/input')({
  server: { handlers: { GET: handler } },
})
