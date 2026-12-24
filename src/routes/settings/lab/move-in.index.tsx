import { createFileRoute } from '@tanstack/react-router'

import { MoveInPage } from '#/components/move-in/move-in-page'
import { WorkspaceAdminRefusal } from '../workspace/-admin-refusal'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/move-in/')({
  component: MoveInSettings,
})

function MoveInSettings() {
  const { context } = Route.useRouteContext()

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

  return <MoveInPage workspaceId={context.workspace?.id ?? ''} />
}
