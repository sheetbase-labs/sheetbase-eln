import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { MoveToFolderDialog } from '#/components/folders/move-to-folder-dialog'
import type { MoveToFolderTarget } from '#/components/folders/move-to-folder-dialog'
import { projectDataClient } from '#/components/projects/project-data'
import { Button } from '#/components/ui/button'
import { ObjectLink } from '#/components/ui/object-link'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid, useRowFocus } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { fetchItemsInFolders, folderItemKeys } from '#/lib/folder-items'
import type { FolderItemKind } from '#/lib/folder-items'
import { fetchProjectSheets } from '#/lib/sheet-instance-data'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'

interface Filed {
  kind: FolderItemKind
  id: string
  name: string
}

const LINK_KIND: Record<FolderItemKind, string> = {
  sheet_instance: 'sheet',
  dataset: 'dataset',
  analysis_view: 'analysis',
  pipeline_definition: 'pipeline',
}

async function names(table: string, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, string>()

  const rows = await projectDataClient.list<{ id: string; name: string }>(
    table,
    `?id=in.(${ids.map(encodeURIComponent).join(',')})&select=id,name`,
  )

  return new Map(rows.map((row) => [row.id, row.name]))
}

/**
 * The datasets, sheets, analyses and pipelines in a project folder. With no
 * folder it lists the project's own sheets and datasets that are not filed yet.
 */
export function FiledItems({
  projectId,
  folderId,
  folderIds,
  canEdit,
}: {
  projectId: string
  folderId: string | null
  folderIds: readonly string[]
  canEdit: boolean
}) {
  const [moving, setMoving] = useState<MoveToFolderTarget | null>(null)

  const filed = useQuery({
    queryKey: folderItemKeys.inFolders(folderIds),
    queryFn: () => fetchItemsInFolders(folderIds),
  })

  const sheets = useQuery({
    queryKey: ['folder-items', 'project-sheets', projectId],
    queryFn: () => fetchProjectSheets(projectId, { archived: false }),
  })

  const datasets = useQuery({
    queryKey: ['folder-items', 'project-datasets', projectId],
    queryFn: () =>
      projectDataClient.list<{ id: string; name: string }>(
        'datasets',
        `?primary_project_id=eq.${encodeURIComponent(projectId)}&archived_at=is.null&select=id,name`,
      ),
  })

  const items = filed.data

  const inFolder = useMemo(
    () => (items ?? []).filter((item) => item.folderId === folderId),
    [items, folderId],
  )

  const lookups = useQuery({
    queryKey: [
      'folder-items',
      'names',
      ...inFolder.map((item) => `${item.kind}:${item.id}`),
    ],
    enabled: folderId !== null && inFolder.length > 0,
    queryFn: async () => {
      const ofKind = (kind: FolderItemKind) =>
        inFolder.filter((item) => item.kind === kind).map((item) => item.id)

      const [sheet, dataset, analysis, pipeline] = await Promise.all([
        names('sheet_instances', ofKind('sheet_instance')),
        names('datasets', ofKind('dataset')),
        names('analysis_views', ofKind('analysis_view')),
        names('pipeline_definitions', ofKind('pipeline_definition')),
      ])

      return { sheet, dataset, analysis, pipeline }
    },
  })

  const rows = useMemo<Filed[]>(() => {
    if (folderId !== null) {
      const found = lookups.data

      return inFolder.map((item) => {
        const table =
          item.kind === 'sheet_instance'
            ? found?.sheet
            : item.kind === 'dataset'
              ? found?.dataset
              : item.kind === 'analysis_view'
                ? found?.analysis
                : found?.pipeline

        return {
          kind: item.kind,
          id: item.id,
          name: table?.get(item.id) ?? '…',
        }
      })
    }

    const taken = new Set((items ?? []).map((item) => item.id))

    return [
      ...(sheets.data ?? [])
        .filter((sheet) => !taken.has(sheet.id))
        .map((sheet) => ({
          kind: 'sheet_instance' as const,
          id: sheet.id,
          name: sheet.name,
        })),
      ...(datasets.data ?? [])
        .filter((dataset) => !taken.has(dataset.id))
        .map((dataset) => ({
          kind: 'dataset' as const,
          id: dataset.id,
          name: dataset.name,
        })),
    ]
  }, [folderId, inFolder, items, lookups.data, sheets.data, datasets.data])

  const { rowSelection, onRowSelectionChange } = useRowFocus(null, () => {})

  const columns: RegistryColumn<Filed>[] = [
    {
      id: 'name',
      header: t('folders.filed.columns.name'),
      cell: ({ row }) => (
        <ObjectLink
          kind={LINK_KIND[row.original.kind]}
          id={row.original.id}
          mono={false}
          className="font-medium"
        >
          {row.original.name}
        </ObjectLink>
      ),
    },
    {
      id: 'kind',
      header: t('folders.filed.columns.kind'),
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {t(`folders.filed.kinds.${row.original.kind}`)}
        </span>
      ),
    },
    {
      id: 'move',
      header: '',
      size: 60,
      cell: ({ row }) =>
        canEdit ? (
          <Button
            size="sm"
            icon="move"
            aria-label={t('folders.moveTo.title', { name: row.original.name })}
            onClick={() =>
              setMoving({
                kind: row.original.kind,
                id: row.original.id,
                name: row.original.name,
                projectId:
                  row.original.kind === 'pipeline_definition' ||
                  row.original.kind === 'analysis_view'
                    ? null
                    : projectId,
              })
            }
          >
            {t('projects.projectFolders.moveEllipsis')}
          </Button>
        ) : null,
    },
  ]

  if (rows.length === 0) return null

  return (
    <div className="flex flex-col gap-2" data-folder-filed-items>
      <SectionHeading as="h3" level="small" className="text-fg-muted">
        {t('folders.filed.title')}
      </SectionHeading>
      <TableBox>
        <RegistryGrid
          label={t('folders.filed.title')}
          rows={rows}
          columns={columns}
          getRowId={(row) => row.id}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          selectable={false}
        />
      </TableBox>
      {moving ? (
        <MoveToFolderDialog
          open
          onOpenChange={(open) => {
            if (!open) setMoving(null)
          }}
          target={moving}
        />
      ) : null}
    </div>
  )
}
