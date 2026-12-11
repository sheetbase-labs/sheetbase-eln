import { createFileRoute, redirect } from '@tanstack/react-router'

import { RecordModelNew } from '#/components/models/record-model-new'

export const Route = createFileRoute('/models/$modelId/records/new')({
  // A material is made on its own page, not in the model's record form.
  beforeLoad: ({ params }) => {
    if (params.modelId === 'material')
      throw redirect({ to: '/materials', search: { new: true } })
  },
  component: ModelRecordNew,
})

function ModelRecordNew() {
  const { modelId } = Route.useParams()

  return <RecordModelNew modelKey={modelId} />
}
