import { createFileRoute } from '@tanstack/react-router'

import { RetentionPanel } from '#/components/settings/retention-panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { canManageSettings } from '#/lib/settings-access'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/retention')({
  component: RetentionSettings,
})

function RetentionSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('quality.retention.title')}>
        {t('quality.retention.subtitle')}
      </SettingsHeader>
      <RetentionPanel
        workspaceId={context.workspace?.id ?? ''}
        canManage={canManageSettings(context.workspace, 'general')}
      />
    </>
  )
}
