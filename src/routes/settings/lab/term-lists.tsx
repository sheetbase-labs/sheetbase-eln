import { createFileRoute } from '@tanstack/react-router'

import { SettingsHeader } from '#/components/settings/settings-page'
import { TermListsPanel } from '#/components/settings/term-lists-panel'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/term-lists')({
  component: TermListsSettings,
})

function TermListsSettings() {
  const { context } = Route.useRouteContext()

  return (
    <>
      <SettingsHeader title={t('settings.termListsPanel.title')}>
        {t('settings.termListsPanel.intro')}
      </SettingsHeader>
      <TermListsPanel
        workspaceId={context.workspace?.id ?? ''}
        canManage={hasCapability(context.workspace?.role, 'schema.edit')}
      />
    </>
  )
}
