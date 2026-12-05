import { createFileRoute } from '@tanstack/react-router'

import { SettingsHeader } from '#/components/settings/settings-page'
import { SidebarPagesPanel } from '#/components/settings/sidebar-pages-panel'
import { canManageSettings } from '#/lib/settings-access'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/sidebar')({
  component: SidebarSettings,
})

function SidebarSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('settings.sidebarPages.title')}>
        {t('settings.sidebarPages.subtitle')}
      </SettingsHeader>
      <SidebarPagesPanel
        workspaceId={context.workspace?.id ?? ''}
        canManage={canManageSettings(context.workspace, 'general')}
      />
    </>
  )
}
