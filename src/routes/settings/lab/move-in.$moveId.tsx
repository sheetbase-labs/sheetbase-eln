import { createFileRoute } from '@tanstack/react-router'

import { MoveRunPage } from '#/components/move-in/move-run-page'
import { WorkspaceAdminRefusal } from '../workspace/-admin-refusal'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/move-in/$moveId')({
  component: MoveRunSettings,
})

function MoveRunSettings() {
  const { context } = Route.useRouteContext()
  const { moveId } = Route.useParams()

  if (!hasCapability(context.workspace?.role, 'schema.edit')) {
    return (
      <WorkspaceAdminRefusal
        workspaceId={context.workspace?.id ?? ''}
        title={t('moveIn.title')}
        reason={t('moveIn.onlyAdmins')}
        description={t('moveIn.onlyAdminsDescription')}
      />
    )
  }

  return <MoveRunPage moveId={moveId} />
}
