import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ImportUploadFlow } from '#/components/import/import-flow'
import { parseCreateContext } from '#/lib/create-context-search'
import type { CreateContextSearch } from '#/lib/create-context-search'

interface ImportSearch extends CreateContextSearch {
  instrument?: string
}

const IMPORT_SEARCH = z.object({ instrument: z.string().min(1).optional() })

export const Route = createFileRoute('/import/')({
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- TanStack Router hands validateSearch the raw URL values as Record<string, unknown>; IMPORT_SEARCH and parseCreateContext decode every key this route reads.
  validateSearch: (search: Record<string, unknown>): ImportSearch => ({
    ...parseCreateContext(search),
    instrument: IMPORT_SEARCH.catch({}).parse(search).instrument,
  }),

  component: ImportRoute,
})

function ImportRoute() {
  const { context } = Route.useRouteContext()

  const { instrument, experiment, dataset, project, returnTo } =
    Route.useSearch()

  return (
    <ImportUploadFlow
      workspaceId={context.workspace?.id ?? ''}
      createdByUserId={context.user.id}
      initialInstrumentId={instrument}
      initialExperimentId={experiment}
      initialDatasetId={dataset}
      initialProjectId={project}
      returnTo={returnTo}
    />
  )
}
