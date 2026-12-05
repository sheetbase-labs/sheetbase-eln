import { t } from '#/copy'
import { Link, createFileRoute } from '@tanstack/react-router'

import { WorkspaceAdminsLine } from '#/components/settings/workspace-admins-line'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { SettingsGeneral } from '#/components/settings/settings-general'
import { SettingsHeader } from '#/components/settings/settings-page'
import { canOpenSettings } from '#/lib/settings-access'

export const Route = createFileRoute('/settings/workspace/')({
  component: General,
})

function General() {
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''

  if (!canOpenSettings(context.workspace, 'general')) {
    return (
      <>
        <SettingsHeader title={t('settings.home.general')} />
        <div className="px-4 md:px-6">
          <EmptyState
            icon="lock"
            title={t('settings.home.onlyWorkspaceAdmins')}
            description={
              <>
                {t('settings.home.workspaceNameTime')}
                <WorkspaceAdminsLine workspaceId={workspaceId} />
              </>
            }
            action={
              <Button
                nativeButton={false}
                render={<Link to="/settings/account/profile" />}
              >
                {t('settings.home.openProfileSettings')}
              </Button>
            }
          />
        </div>
      </>
    )
  }

  return (
    <SettingsGeneral
      workspaceId={workspaceId}
      workspaceName={context.workspace?.name}
    />
  )
}
