import { createFileRoute } from '@tanstack/react-router'

import { SetupFilePanel } from '#/components/settings/setup-file-panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { WorkspaceAdminRefusal } from '../workspace/-admin-refusal'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/setup-file')({
  component: SetupFileSettings,
})

function SetupFileSettings() {
  const { context } = Route.useRouteContext()

  if (!hasCapability(context.workspace?.role, 'schema.edit')) {
    return (
      <WorkspaceAdminRefusal
        workspaceId={context.workspace?.id ?? ''}
        title={t('settings.setupFile.title')}
        reason={t('settings.setupFile.onlyAdmins')}
        description={t('settings.setupFile.onlyAdminsDescription')}
      />
    )
  }

  return (
    <>
      <SettingsHeader title={t('settings.setupFile.title')}>
        {t('settings.setupFile.intro')}
      </SettingsHeader>
      <SetupFilePanel labName={context.workspace?.name} />
    </>
  )
}
