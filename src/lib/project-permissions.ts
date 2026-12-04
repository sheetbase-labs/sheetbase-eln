import { useQuery } from '@tanstack/react-query'

import { notebookDataClient } from '#/lib/notebook-data'
import { fetchMyProjectAssignments } from '#/lib/workspace-access'

export interface ManageProjectPermission {
  canManage: boolean
  isLoading: boolean
}

export function useCanManageProject(
  projectId: string,
  leadUserId: string | null | undefined,
  userId: string,
): ManageProjectPermission {
  const assignments = useQuery({
    queryKey: ['ui-port', 'project-permissions', 'mine'],
    queryFn: () => fetchMyProjectAssignments(notebookDataClient),
    staleTime: 60_000,
    retry: false,
  })

  const isLead = Boolean(leadUserId) && leadUserId === userId

  const assigned = (assignments.data ?? []).some(
    (row) => row.project_id === projectId && row.can_manage,
  )

  return { canManage: isLead || assigned, isLoading: assignments.isLoading }
}
