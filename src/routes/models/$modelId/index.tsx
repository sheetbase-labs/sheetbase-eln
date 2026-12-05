import { createFileRoute, redirect } from '@tanstack/react-router'

import { builtInModel } from '#/lib/built-in-models'
import { isUuid } from '#/lib/field-value-validation'

export const Route = createFileRoute('/models/$modelId/')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to:
        isUuid(params.modelId) || builtInModel(params.modelId)
          ? '/models/$modelId/fields'
          : '/models/$modelId/records',
      params,
    })
  },
})
