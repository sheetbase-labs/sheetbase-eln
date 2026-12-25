import { createFileRoute, redirect } from '@tanstack/react-router'

import { NewRecordDialog } from '#/components/models/record-model-new'
import { RecordModelRecords } from '#/components/models/record-model-records'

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
  const { context } = Route.useRouteContext()
  const navigate = Route.useNavigate()

  return (
    <>
      <RecordModelRecords modelKey={modelId} role={context.workspace?.role} />
      <NewRecordDialog
        modelKey={modelId}
        onOpenChange={(open) => {
          if (!open)
            void navigate({
              to: '/models/$modelId/records',
              params: { modelId },
              replace: true,
            })
        }}
      />
    </>
  )
}
