import { createFileRoute } from '@tanstack/react-router'

import { AiPreferencesPanel } from '#/components/settings/ai-preferences-panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { t } from '#/copy'
import { canManageSettings } from '#/lib/settings-access'

export const Route = createFileRoute('/settings/account/ai-preferences')({
  component: AiPreferencesSettings,
})

function AiPreferencesSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('features.aiPreferences.page.title')}>
        {t('features.aiPreferences.page.subtitle')}
      </SettingsHeader>
      <AiPreferencesPanel
        workspaceId={context.workspace?.id ?? ''}
        canManageLab={canManageSettings(context.workspace, 'ai')}
      />
    </>
  )
}
