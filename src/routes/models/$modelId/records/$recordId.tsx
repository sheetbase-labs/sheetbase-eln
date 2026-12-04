import { createFileRoute } from '@tanstack/react-router'

import { RecordModelRecord } from '#/components/models/record-model-record'

export const Route = createFileRoute('/models/$modelId/records/$recordId')({
  component: ModelRecordDetail,
})

function ModelRecordDetail() {
  const { modelId, recordId } = Route.useParams()
  const { context } = Route.useRouteContext()

  return (
    <RecordModelRecord
      modelKey={modelId}
      recordId={recordId}
      role={context.workspace?.role}
    />
  )
}
