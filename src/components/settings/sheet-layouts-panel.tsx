import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SettingsBody } from '#/components/settings/settings-page'
import { ListLoadError } from '#/components/ui/list-load-error'
import { EmptyState } from '#/components/ui/empty-state'
import { Section } from '#/components/ui/layout'
import { Skeleton } from '#/components/ui/skeleton'
import { TableBox } from '#/components/ui/table'
import { t } from '#/copy'
import { fetchSheetDefinitions } from '#/lib/sheet-definition-data'
import type { SheetDefinition } from '#/lib/sheet-definition-data'

export const SHEET_LAYOUTS_PATH = '/settings/lab/sheet-layouts'

const columns: RegistryColumn<SheetDefinition>[] = [
  {
    id: 'name',
    header: t('settings.sheetLayouts.name'),
    accessorFn: (layout) => layout.name,
    cell: ({ row }) => (
      <span className="font-medium text-fg">{row.original.name}</span>
    ),
  },
  {
    id: 'about',
    header: t('settings.sheetLayouts.about'),
    accessorFn: (layout) => layout.description ?? '',
    cell: ({ row }) => (
      <span className="block truncate text-fg-muted">
        {row.original.description ?? ''}
      </span>
    ),
  },
  {
    id: 'status',
    header: t('settings.sheetLayouts.status'),
    accessorFn: (layout) => layout.lifecycle,
    cell: ({ row }) =>
      row.original.lifecycle === 'retired'
        ? t('settings.sheetLayouts.retired')
        : t('settings.sheetLayouts.active'),
  },
]

export function SheetLayoutsPanel() {
  const navigate = useNavigate()

  const layouts = useQuery({
    queryKey: ['sheet-definitions'],
    queryFn: () => fetchSheetDefinitions(),
  })

  if (layouts.isLoading)
    return (
      <SettingsBody>
        <Skeleton className="h-24 w-full" />
      </SettingsBody>
    )

  if (layouts.error || !layouts.data)
    return (
      <SettingsBody>
        <ListLoadError
          list={t('common.lists.sheetLayouts')}
          error={layouts.error}
          onRetry={() => void layouts.refetch()}
          retrying={layouts.isFetching}
        />
      </SettingsBody>
    )

  return (
    <SettingsBody>
      <Section title={t('settings.sheetLayouts.listTitle')} wide>
        {layouts.data.length ? (
          <TableBox>
            <RegistryGrid
              label={t('settings.sheetLayouts.listTitle')}
              rows={layouts.data}
              columns={columns}
              getRowId={(layout) => layout.id}
              onRowClick={(layout) =>
                void navigate({
                  to: '/sheet-definitions/$definitionId',
                  params: { definitionId: layout.id },
                  search: { version: undefined, returnTo: SHEET_LAYOUTS_PATH },
                })
              }
            />
          </TableBox>
        ) : (
          <EmptyState
            icon="template"
            title={t('settings.sheetLayouts.emptyTitle')}
            description={t('settings.sheetLayouts.emptyBody')}
          />
        )}
      </Section>
    </SettingsBody>
  )
}
