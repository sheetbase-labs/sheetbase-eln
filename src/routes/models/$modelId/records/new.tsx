import { createFileRoute } from '@tanstack/react-router'

import { RecordModelNew } from '#/components/models/record-model-new'

export const Route = createFileRoute('/models/$modelId/records/new')({
  component: ModelRecordNew,
})

function ModelRecordNew() {
  const { modelId } = Route.useParams()

  return <RecordModelNew modelKey={modelId} />
}
