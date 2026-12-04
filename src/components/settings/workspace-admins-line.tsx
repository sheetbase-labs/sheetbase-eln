import { useQuery } from '@tanstack/react-query'

import {
  formatAdminNames,
  getWorkspaceAdmins,
  workspaceAdminsKey,
} from '#/lib/workspace-admins'
import { t } from '#/copy'

export function WorkspaceAdminsLine({
  workspaceId,
  className,
}: {
  workspaceId: string
  className?: string
}) {
  const admins = useQuery({
    queryKey: workspaceAdminsKey(workspaceId),
    queryFn: () => getWorkspaceAdmins(),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  })

  const names = formatAdminNames(admins.data ?? [])

  if (!names) return null

  return (
    <span className={className}>
      {t('settings.workspaceAdminsLine.workspaceAdmins', { names })}
    </span>
  )
}
