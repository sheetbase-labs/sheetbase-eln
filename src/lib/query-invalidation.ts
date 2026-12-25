import type { QueryClient, QueryKey } from '@tanstack/react-query'

import { measurementTableKeys } from '#/components/models/dataset-subtype-data'
import { modelTypeQueryKeys } from '#/components/models/model-subtype-data'
import { modelsQueryKeys } from '#/components/models/models-data'
import { notebookQueryKeys } from '#/lib/notebook-data'
import { reportKeys } from '#/lib/reports'
import { requestKeys } from '#/lib/requests'

// Routine data mutations must never wipe `['root-context']` or
// `['workspace-access', ...]`: those hold shell, permission and member data
// that no record/model change affects. Prefer these helpers (and the scoped
// keys in `live-events.ts`) over invalidating the whole cache.

const HOME_PREFIXES = [
  'home-counts',
  'home-recents',
  'home-activity',
  'home-reviews',
  'home-materials',
  'home-experiments',
] as const

const WORKSPACE_COLLECTION_PREFIXES = [
  'notebook',
  'projects',
  'work-items',
  'ui-port',
  'scientific-table',
  'scientific-tables',
  'scientific-rows',
  'comments',
  ...HOME_PREFIXES,
] as const

function invalidateAll(queryClient: QueryClient, keys: readonly QueryKey[]) {
  return Promise.all(
    keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  ).then(() => undefined)
}

function listKeysForKind(kind: string | undefined): QueryKey[] {
  switch (kind) {
    case 'experiment': {
      return [['ui-port', 'experiments']]
    }

    case 'protocol':
    case 'protocol_template': {
      return [['ui-port', 'protocols']]
    }

    case 'report': {
      return [reportKeys.all, ['reports']]
    }

    case 'sample': {
      return [['ui-port', 'samples'], ['samples']]
    }

    default: {
      return []
    }
  }
}

export function invalidateRecordChange(
  queryClient: QueryClient,
  options: { recordId?: string; kind?: string } = {},
) {
  const { recordId, kind } = options

  const keys: QueryKey[] = [
    ['notebook', 'records'],
    notebookQueryKeys.projectsList(),
    ['work-items'],
    ['ui-port', 'record-models'],
    ...HOME_PREFIXES.map((prefix): QueryKey => [prefix]),
    ...listKeysForKind(kind),
  ]

  if (recordId) {
    keys.push(
      notebookQueryKeys.record(recordId),
      notebookQueryKeys.activity(recordId),
    )
  }

  return invalidateAll(queryClient, keys)
}

export function invalidateAssistantChanges(
  queryClient: QueryClient,
  kinds: readonly (string | undefined)[],
) {
  const keys: QueryKey[] = WORKSPACE_COLLECTION_PREFIXES.map(
    (prefix): QueryKey => [prefix],
  )

  const touched = kinds.filter(Boolean).join(' ')

  if (/request|form/.test(touched)) keys.push(requestKeys.all)

  if (/model|schema|field/.test(touched)) keys.push(modelTypeQueryKeys.all)

  return invalidateAll(queryClient, keys)
}

export function invalidateModelSchemaChange(
  queryClient: QueryClient,
  scope: 'record-model' | 'dataset-schema',
) {
  const keys: QueryKey[] =
    scope === 'record-model'
      ? [
          modelTypeQueryKeys.all,
          ['ui-port', 'record-models'],
          ['ui-port', 'models'],
        ]
      : [measurementTableKeys.all, modelsQueryKeys.list, ['ui-port', 'models']]

  return invalidateAll(queryClient, keys)
}
