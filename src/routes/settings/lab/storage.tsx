import { createFileRoute } from '@tanstack/react-router'

import { SettingsHeader } from '#/components/settings/settings-page'
import { StorageLocationsPanel } from '#/components/settings/storage-locations-panel'
import { canManageSettings } from '#/lib/settings-access'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/storage')({
  component: StorageSettings,
})

function StorageSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('settings.storage.storageLocations')}>
        {t('settings.storage.whereSamplesKept')}
      </SettingsHeader>
      <StorageLocationsPanel
        workspaceId={context.workspace?.id ?? ''}
        canManage={canManageSettings(context.workspace, 'storage')}
      />
    </>
  )
}
