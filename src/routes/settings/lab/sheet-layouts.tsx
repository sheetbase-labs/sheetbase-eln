import { createFileRoute } from '@tanstack/react-router'

import { SheetLayoutsPanel } from '#/components/settings/sheet-layouts-panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { t } from '#/copy'

export const Route = createFileRoute('/settings/lab/sheet-layouts')({
  component: SheetLayoutsSettings,
})

function SheetLayoutsSettings() {
  return (
    <>
      <SettingsHeader title={t('settings.sheetLayouts.title')}>
        {t('settings.sheetLayouts.intro')}
      </SettingsHeader>
      <SheetLayoutsPanel />
    </>
  )
}
