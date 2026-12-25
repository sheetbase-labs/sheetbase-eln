import { Link, createFileRoute } from '@tanstack/react-router'

import { DirectorySyncSection } from '#/components/settings/directory-sync'
import { JoinDomainsSection } from '#/components/settings/join-domains'
import {
  SettingsBody,
  SettingsHeader,
} from '#/components/settings/settings-page'
import { SignInGroupsSection } from '#/components/settings/sign-in-groups'
import { Button } from '#/components/ui/button'
import { canManageSettings } from '#/lib/settings-access'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/workspace/joining')({
  component: Joining,
})

function Joining() {
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''
  const canManage = canManageSettings(context.workspace, 'members')

  return (
    <>
      <SettingsHeader
        title={t('settings.members.waysToJoin')}
        actions={
          <Button
            nativeButton={false}
            render={<Link to="/settings/workspace/members" />}
          >
            {t('settings.roles.backMembers')}
          </Button>
        }
      />
      <SettingsBody>
        <JoinDomainsSection
          workspaceId={workspaceId}
          canManage={canManage}
          ownEmail={context.user.email}
        />
        <SignInGroupsSection workspaceId={workspaceId} canManage={canManage} />
        <DirectorySyncSection workspaceId={workspaceId} canManage={canManage} />
      </SettingsBody>
    </>
  )
}
