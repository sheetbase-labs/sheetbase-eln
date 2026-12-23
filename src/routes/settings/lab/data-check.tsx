import { createFileRoute } from '@tanstack/react-router'

import { DataCheckPanel } from '#/components/data-check/data-check-panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/data-check')({
  component: DataCheckSettings,
})

function DataCheckSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('settings.dataCheck.title')}>
        {t('settings.dataCheck.intro')}
      </SettingsHeader>
      <DataCheckPanel
        workspaceId={context.workspace?.id ?? ''}
        canManage={hasCapability(context.workspace?.role, 'schema.edit')}
      />
    </>
  )
}
