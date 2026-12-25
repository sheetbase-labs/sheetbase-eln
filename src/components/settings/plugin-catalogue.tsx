import { useQuery } from '@tanstack/react-query'

import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { Skeleton } from '#/components/ui/skeleton'
import { Status } from '#/components/ui/status'
import { t } from '#/copy'
import {
  loadCatalogue,
  pluginCatalogueQueryKey,
} from '#/lib/extensions/catalogue-client'
import type { CatalogueEntryView } from '#/lib/extensions/catalogue-client'

/** The plugins this install can add, with who signed each, before any is installed. */
export function PluginCatalogue({
  onChoose,
}: {
  onChoose: (entry: CatalogueEntryView) => void
}) {
  const catalogue = useQuery({
    queryKey: pluginCatalogueQueryKey,
    queryFn: loadCatalogue,
  })

  if (catalogue.isLoading) return <Skeleton className="h-24 w-full" />

  if (!catalogue.data)
    return (
      <ListLoadError
        list={t('common.lists.plugins')}
        error={catalogue.error}
        onRetry={() => void catalogue.refetch()}
        retrying={catalogue.isFetching}
        inline
      />
    )

  return <PluginCatalogueList entries={catalogue.data} onChoose={onChoose} />
}

/** The rows of the catalogue. */
export function PluginCatalogueList({
  entries,
  onChoose,
}: {
  entries: CatalogueEntryView[]
  onChoose: (entry: CatalogueEntryView) => void
}) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {entries.map((entry) => {
        const count = entry.adds.reduce((n, group) => n + group.items.length, 0)

        return (
          <li
            key={entry.entry}
            className="flex items-start justify-between gap-3 py-2.5"
          >
            <div className="min-w-0">
              <div className="text-body font-medium text-fg">
                {entry.name}{' '}
                <span className="font-normal text-fg-muted">
                  {entry.version}
                </span>
              </div>
              <p className="text-label text-fg-muted">{entry.description}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-faint">
                <span>{t('plugins.admin.catalogue.adds', { count })}</span>
                <span>
                  {entry.permissions.length === 0
                    ? t('plugins.admin.catalogue.noPermissions')
                    : entry.permissions.length === 1
                      ? t('plugins.admin.catalogue.permissionsOne')
                      : t('plugins.admin.catalogue.permissions', {
                          count: entry.permissions.length,
                        })}
                </span>
                <Status
                  tone={entry.trust.state === 'verified' ? 'ok' : 'draft'}
                >
                  {entry.trust.state === 'verified'
                    ? t('plugins.admin.catalogue.signedBy', {
                        signer: entry.trust.signer,
                      })
                    : t('plugins.admin.catalogue.unsigned')}
                </Status>
                <span>
                  {entry.source === 'included'
                    ? t('plugins.admin.catalogue.included')
                    : t('plugins.admin.catalogue.example')}
                </span>
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onChoose(entry)}
            >
              {entry.installed
                ? t('plugins.admin.catalogue.review', {
                    version: entry.installed.version,
                  })
                : t('plugins.admin.catalogue.add')}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
