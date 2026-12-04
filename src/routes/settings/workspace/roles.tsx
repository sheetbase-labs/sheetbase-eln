import { Link, createFileRoute } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { RolesAndPermissions } from '#/components/settings/roles-and-permissions'
import { SettingsHeader } from '#/components/settings/settings-page'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/workspace/roles')({
  component: Roles,
})

function Roles() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader
        title={t('settings.roles.rolesPermissions')}
        actions={
          <Button
            nativeButton={false}
            render={<Link to="/settings/workspace/members" />}
          >
            {t('settings.roles.backMembers')}
          </Button>
        }
      ></SettingsHeader>
      <RolesAndPermissions
        workspaceId={context.workspace?.id ?? ''}
        canEdit={context.workspace?.role === 'owner'}
      />
    </>
  )
}
