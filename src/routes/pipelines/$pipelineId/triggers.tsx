import { createFileRoute, redirect } from '@tanstack/react-router'

/** Where a pipeline's starts used to be; saved links still come here. */
export const Route = createFileRoute('/pipelines/$pipelineId/triggers')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/pipelines/$pipelineId/starts',
      params: { pipelineId: params.pipelineId },
      replace: true,
    })
  },
})
