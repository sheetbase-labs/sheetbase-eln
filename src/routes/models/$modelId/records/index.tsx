import { createFileRoute, redirect } from '@tanstack/react-router'

import { isUuid } from '#/lib/field-value-validation'

import { RecordModelRecords } from '#/components/models/record-model-records'

export const Route = createFileRoute('/models/$modelId/records/')({
  beforeLoad: ({ params }) => {
    if (isUuid(params.modelId))
      throw redirect({ to: '/models/$modelId/fields', params })
  },
  component: ModelRecords,
})

function ModelRecords() {
  const { modelId } = Route.useParams()
  const { context } = Route.useRouteContext()

  return (
    <RecordModelRecords modelKey={modelId} role={context.workspace?.role} />
  )
}
