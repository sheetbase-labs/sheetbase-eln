import { createFileRoute } from '@tanstack/react-router'

import { SettingsHeader } from '#/components/settings/settings-page'
import { UnitsPanel } from '#/components/settings/units-panel'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/units')({
  component: UnitsSettings,
})

function UnitsSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('settings.unitsPanel.title')}>
        {t('settings.unitsPanel.intro')}
      </SettingsHeader>
      <UnitsPanel
        workspaceId={context.workspace?.id ?? ''}
        canManage={hasCapability(context.workspace?.role, 'schema.edit')}
      />
    </>
  )
}
