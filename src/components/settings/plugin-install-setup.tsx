import { Notice } from '#/components/ui/alert'
import { t } from '#/copy'
import type { PluginCheckResult } from '#/lib/extensions/install.server'

const COUNTS = ['create', 'same', 'conflict', 'pending', 'blocked'] as const

// What a plugin's own setup would do here, shown before the plugin is added.
export function PluginInstallSetup({ plugin }: { plugin: PluginCheckResult }) {
  const { setup } = plugin

  if (!setup) return null
  const counts = setup.preview?.counts

  return (
    <Notice title={t('plugins.admin.setup.installTitle')}>
      <p>{t('plugins.admin.setup.installBody')}</p>
      <ul className="mt-2 list-disc pl-4">
        {setup.items.map((item) => (
          <li key={`${item.section}/${item.key}`}>
            {t(`settings.setupFile.kinds.${item.section}`)}: {item.label}
          </li>
        ))}
      </ul>
      {counts ? (
        <p className="mt-2 text-fg-muted">
          {COUNTS.flatMap((name) =>
            counts[name] > 0
              ? [
                  t(`plugins.admin.setup.installCounts.${name}`, {
                    count: counts[name],
                  }),
                ]
              : [],
          ).join(' · ')}
        </p>
      ) : null}
      {plugin.existing ? (
        <p className="mt-2 text-fg-muted">
          {t('plugins.admin.setup.installUpdate')}
        </p>
      ) : null}
    </Notice>
  )
}
