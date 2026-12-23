import { Link, createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { usePlatform } from '#/lib/use-platform'
import { useShortcuts } from '#/components/shortcuts/shortcut-provider'
import { ShortcutGroups } from '#/components/shortcuts/shortcuts-dialog'
import { Button } from '#/components/ui/button'
import { Kbd } from '#/components/ui/kbd'
import { Tabs } from '#/components/ui/tabs'
import { requestShortcutsDialog } from '#/lib/shortcuts-dialog'

import { ReleaseCard } from '../help'
import { rich, t } from '#/copy'
import { PageHeader } from '#/components/ui/layout'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

const shortcutsSearchSchema = z.object({
  os: z.enum(['mac', 'windows']).optional().catch(undefined),
})

type ShortcutsSearch = z.infer<typeof shortcutsSearchSchema>

export const Route = createFileRoute('/help/shortcuts')({
  validateSearch: (search): ShortcutsSearch =>
    shortcutsSearchSchema.parse(search),
  component: Shortcuts,
})

function Shortcuts() {
  const platform = usePlatform()

  const { os = platform === 'mac' ? 'mac' : 'windows' } = Route.useSearch()
  const { registry } = useShortcuts()

  return (
    <div className="flex flex-col">
      <PageHeader
        trail={[
          { label: t('settings.help.shortcuts.help'), link: { to: '/help' } },
          { label: t('settings.help.shortcuts.keyboardShortcuts') },
        ]}
        title={t('settings.help.shortcuts.keyboardShortcuts')}
        actions={
          <Tabs
            mode="url"
            variant="segment"
            value={os}
            label={t('settings.help.shortcuts.keyboard')}
            items={(['mac', 'windows'] as const).map((o) => ({
              key: o,
              label:
                o === 'mac' ? 'Mac' : t('settings.help.shortcuts.windowsLinux'),
              link: {
                to: '/help/shortcuts',
                search: { os: o },
                replace: true,
              },
            }))}
          />
        }
        notice={
          <p className="m-0 text-body text-fg-muted">
            {rich('settings.help.shortcuts.pressForAll', {
              key: <Kbd>?</Kbd>,
            })}
          </p>
        }
      />
      <div className="grid grid-cols-1 gap-8 px-4 pb-10 pt-5 md:px-8 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex min-w-0 flex-col gap-5">
          <ShortcutGroups
            definitions={registry.definitions.filter(
              (definition) => !definition.additional,
            )}
            platform={os === 'mac' ? 'mac' : 'other'}
          />
          <section className="flex flex-col gap-3">
            <SectionHeading>
              {t('settings.help.shortcuts.additionalNavigationShortcuts')}
            </SectionHeading>
            <ShortcutGroups
              definitions={registry.definitions.filter(
                (definition) => definition.additional,
              )}
              platform={os === 'mac' ? 'mac' : 'other'}
              headingLevel={3}
            />
          </section>
          <div>
            <Button onClick={requestShortcutsDialog}>
              {t('settings.help.shortcuts.showKeyboardShortcuts')}
            </Button>
          </div>
          <section
            id="focus-order"
            className="flex scroll-mt-5 flex-col gap-2 text-body"
          >
            <SectionHeading>
              {t('settings.help.shortcuts.focusOrder')}
            </SectionHeading>
            <p>{t('settings.help.shortcuts.tabStartsSkip')}</p>
            <p>{t('settings.help.shortcuts.enterEditsSheet')}</p>
            <p>{t('settings.help.shortcuts.overlaysTakeFocus')}</p>
          </section>
        </div>
        <aside
          aria-label={t('settings.help.shortcuts.aboutReleaseAria')}
          className="flex flex-col gap-4 lg:sticky lg:top-5 lg:self-start"
        >
          <Card
            render={<section />}
            tone="plain"
            className="flex flex-col gap-1.5 text-label leading-[18px]"
          >
            <SectionHeading level="small">
              {t('settings.help.shortcuts.alsoUseful')}
            </SectionHeading>
            <Link to="/help/records">
              {t('settings.help.shortcuts.howRecordsReviews')}
            </Link>
            <Link to="/help">{t('settings.help.shortcuts.helpCentre')}</Link>
          </Card>
          <ReleaseCard />
        </aside>
      </div>
    </div>
  )
}
