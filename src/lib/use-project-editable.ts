import { useQuery } from '@tanstack/react-query'

import {
  fetchProject,
  notebookDataClient,
  notebookQueryKeys,
} from './notebook-data'
import type { DataClient } from './data-client'
import { fetchMyProjectPermissions } from './workspace-access'

// Whether the person may change things in this project: they can edit it and
// it isn't archived. The server refuses writes otherwise, so screens hide the
// controls instead of offering a change that comes back refused. Only a
// loaded answer takes editing away, so nothing flickers read-only while it
// loads. Records outside a project follow the role alone.
export function useProjectEditable(
  projectId: string | null | undefined,
  client: DataClient = notebookDataClient,
): boolean {
  const permissions = useQuery({
    queryKey: ['workspace', 'my-project-permissions-map'],
    queryFn: () => fetchMyProjectPermissions(client),
    staleTime: 60_000,
    enabled: Boolean(projectId),
  })

  const project = useQuery({
    queryKey: notebookQueryKeys.project(projectId ?? 'none'),
    queryFn: () => fetchProject(client, projectId ?? ''),
    enabled: Boolean(projectId),
  })

  if (!projectId) return true

  if (project.data?.archivedAt) return false

  return !permissions.data || permissions.data.get(projectId)?.can_edit === true
}
