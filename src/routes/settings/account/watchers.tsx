import { createFileRoute } from '@tanstack/react-router'

import { LabWatchersPanel } from '#/components/settings/lab-watchers-panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/account/watchers')({
  component: WatchersSettings,
})

function WatchersSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('agents.watchers.title')}>
        {t('agents.watchers.subtitle')}
      </SettingsHeader>
      <LabWatchersPanel workspaceId={context.workspace?.id ?? ''} />
    </>
  )
}
