import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { Button } from '#/components/ui/button'
import { Skeleton } from '#/components/ui/skeleton'
import { Status } from '#/components/ui/status'
import { t } from '#/copy'

const entrySchema = z.object({
  entry: z.string(),
  source: z.enum(['included', 'example']),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  permissions: z.array(z.string()),
  adds: z.array(
    z.object({
      point: z.string(),
      items: z.array(z.object({ id: z.string() })),
    }),
  ),
  trust: z.discriminatedUnion('state', [
    z.object({ state: z.literal('unsigned') }),
    z.object({ state: z.literal('verified'), signer: z.string() }),
    z.object({ state: z.literal('refused'), message: z.string() }),
  ]),
  installed: z.object({ version: z.string(), status: z.string() }).nullable(),
})

export type CatalogueEntryView = z.infer<typeof entrySchema>

export const pluginCatalogueQueryKey = ['plugin-catalogue'] as const

async function loadCatalogue(): Promise<CatalogueEntryView[]> {
  const response = await fetch('/api/plugins/catalogue')

  if (!response.ok) throw new Error('catalogue')

  return z
    .object({ plugins: z.array(entrySchema) })
    .parse(await response.json()).plugins
}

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

  if (catalogue.isError || !catalogue.data)
    return (
      <p className="text-body text-fg-muted">
        {t('plugins.admin.catalogue.failed')}
      </p>
    )

  return (
    <ul className="flex flex-col divide-y divide-border">
      {catalogue.data.map((entry) => {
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
