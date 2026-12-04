import { useQuery } from '@tanstack/react-query'

import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import { fetchMyProjectAssignments } from '#/lib/workspace-access'

export const projectAccessQueryKey = [
  'workspace',
  'my-project-assignments',
] as const

export function useHasProjectAccess(
  client: DataClient = notebookDataClient,
): boolean | undefined {
  const query = useQuery({
    queryKey: projectAccessQueryKey,
    queryFn: () => fetchMyProjectAssignments(client),
    staleTime: 60_000,
  })

  if (!query.data) return undefined

  return query.data.length > 0
}

export function noProjectAccessTitle(noun: string): string {
  return t('projects.projectAccess.title', { noun })
}

export const NO_PROJECT_ACCESS_BODY = t('projects.projectAccess.body')
