import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router'
import { RecordUnavailable } from '#/components/ui/record-unavailable'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '#/copy'
import { MoveToFolderDialog } from '#/components/folders/move-to-folder-dialog'
import { PublishDialog } from '#/components/plugins/publish-dialog'
import type { PublisherItem } from '#/components/plugins/publish-dialog'
import { PageHeader } from '#/components/ui/layout'
import { TitleLoading } from '#/components/ui/title-loading'
import type { Crumb } from '#/components/ui/breadcrumb'
import { Button } from '#/components/ui/button'
import type { TabsProps } from '#/components/ui/tabs'
import { DatasetContractBadge } from '#/components/contracts/dataset-contract-badge'
import { RecordPage } from '#/components/record-page/record-page'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'
import {
  datasetValidation,
  useDatasetSummaries,
} from '#/components/datasets/datasets-data'
import type { DatasetListRow } from '#/components/datasets/datasets-data'
import type { ResolvedRunnerPoints } from '#/lib/extensions/runner-points'
import type { DatasetDetailTab } from '#/components/datasets/dataset-detail-tabs'
import { DatasetHistoryTab } from '#/components/datasets/dataset-history-tab'
import { DatasetArchive } from '#/components/datasets/dataset-archive'
import { DatasetImportsTab } from '#/components/datasets/dataset-imports-tab'
import { DatasetModelUpgrade } from '#/components/datasets/dataset-model-upgrade'
import {
  DatasetPipelineMenuItems,
  useDatasetPipelineRuns,
} from '#/components/datasets/dataset-run-pipeline'
import {
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
} from '#/components/ui/dropdown-menu'
import { hasCapability } from '#/lib/capability'
import { DatasetUsedByTab } from '#/components/datasets/dataset-used-by-tab'
import { fetchProject, notebookDataClient } from '#/lib/notebook-data'
import { useRecentViewTracking } from '#/lib/recents'
import { resolveIdentifierParam } from '#/lib/identifier-resolution'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { useUserNames } from '#/lib/user-names'

import { datasetFacts } from './-dataset-facts'
import {
  datasetVersionsQueryKey,
  parseDatasetDetailSearch,
} from './-dataset-search'
import { DatasetSidePanel } from './-dataset-side'

export const Route = createFileRoute('/datasets/$datasetId')({
  validateSearch: parseDatasetDetailSearch,
  beforeLoad: async ({ context: rootContext, params, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    await resolveIdentifierParam({
      entity: 'dataset',
      ref: params.datasetId,
      href: location.href,
    })

    return { context }
  },
  component: DatasetLayout,
})

export interface DatasetVersion {
  id: string
  label: string
  createdAt: string
  createdByUserId: string | null
  sourceDatasetRevision: number
  rowCount: number
}

export function useDatasetVersions<
  TVersion extends DatasetVersion = DatasetVersion,
>(datasetId: string) {
  return useQuery({
    queryKey: datasetVersionsQueryKey(datasetId),
    queryFn: () =>
      notebookDataClient.rpc<TVersion[]>('dataset_version_list', {
        p_dataset_id: datasetId,
      }),
  })
}

function DatasetLayout() {
  const { datasetId } = Route.useParams()
  const summaries = useDatasetSummaries()
  const dataset = summaries.data?.find((d) => d.uuid === datasetId)

  useRecentViewTracking('dataset', dataset?.uuid)

  if (!dataset) return <DatasetUnavailable summaries={summaries} />

  return <DatasetRecord dataset={dataset} />
}

function DatasetRecord({ dataset }: { dataset: DatasetListRow }) {
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  const navigate = useNavigate()
  const versions = useDatasetVersions(dataset.uuid)

  const { exporters: pluginExporters, publishers: pluginPublishers } =
    useExtensionPoints().data

  const [publishing, setPublishing] = useState<PublisherItem | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [filing, setFiling] = useState(false)

  const latestVersionId = latestVersion(versions.data)
  const project = useDatasetProjectTitle(dataset.projectId)

  const { userLabel } = useUserNames(
    dataset.createdByUserId ? [dataset.createdByUserId] : [],
  )

  const pipelineRuns = useDatasetPipelineRuns({
    workspaceId: context.workspace?.id ?? '',
    latestVersionId,
    onStarted: (started) =>
      void navigate({
        to: '/pipelines/runs/$runId',
        params: { runId: started.id },
      }),
  })

  const params = { datasetId: dataset.uuid }
  const current = datasetSection(pathname, search.view)

  const role = context.workspace?.role
  const canArchive = hasCapability(role, 'record.create')
  const exportable = !dataset.archived && current !== 'compare'

  const wide = current === 'rows' || current === 'compare'

  return (
    <RecordPage
      recordId={null}

      // Shown whole or not at all: a trail drawn first with a stand-in
      // project name moves every link after it when the name arrives, and a
      // click on one of them lands on the wrong place or is lost.
      trail={project.ready ? datasetTrail(dataset, project.title) : []}
      title={dataset.name}
      identifier={dataset.id}
      status={datasetValidation(dataset)}
      facts={datasetFacts(dataset, userLabel)}
      marks={<DatasetContractBadge datasetId={dataset.uuid} />}
      actions={
        <DatasetActions dataset={dataset} role={role} exportable={exportable} />
      }
      favourite={{ kind: 'dataset', objectId: dataset.uuid }}
      moreLabel={t('data.datasetPage.ariaMoreDatasetActions')}
      more={
        exportable || canArchive ? (
          <DatasetMoreItems
            dataset={dataset}
            exportable={exportable}
            canArchive={canArchive}
            pluginExporters={pluginExporters}
            pluginPublishers={pluginPublishers}
            pipelineRuns={pipelineRuns}
            latestVersionId={latestVersionId}
            onPublish={setPublishing}
            onArchive={() => setArchiveOpen(true)}
            onMove={() => setFiling(true)}
          />
        ) : null
      }
      stateLine={
        dataset.archived ? (
          <DatasetArchivedLine
            canRestore={canArchive}
            onRestore={() => setArchiveOpen(true)}
          />
        ) : null
      }
      tabs={datasetTabs({
        rows: dataset.rows,
        versionCount: versions.data?.length ?? 0,
        current,
        params,
      })}
      sideLabel={t('data.datasetPage.datasetContext')}
      side={
        wide ? null : (
          <DatasetSidePanel dataset={dataset} versions={versions.data ?? []} />
        )
      }
      overlays={
        <>
          {pipelineRuns.dialog}
          {publishing ? (
            <PublishDialog
              publisher={publishing}
              datasetName={dataset.name}
              datasetId={dataset.uuid}
              onClose={() => setPublishing(null)}
            />
          ) : null}
          <MoveToFolderDialog
            open={filing}
            onOpenChange={setFiling}
            target={{
              kind: 'dataset',
              id: dataset.uuid,
              name: dataset.name,
              projectId: dataset.projectId,
            }}
          />
          <DatasetArchive
            datasetId={dataset.uuid}
            name={dataset.name}
            archived={dataset.archived}
            canEdit={canArchive}
            open={archiveOpen}
            onOpenChange={setArchiveOpen}
            onDone={(nowArchived) => {
              if (nowArchived) void navigate({ to: '/datasets' })
            }}
          />
        </>
      }
      flush
      fill={wide}
    >
      <DatasetSection datasetId={dataset.uuid} view={search.view} />
    </RecordPage>
  )
}

function useDatasetProjectTitle(projectId: string | null) {
  const project = useQuery({
    queryKey: ['ui-port', 'dataset-project', projectId ?? ''],
    queryFn: () =>
      projectId ? fetchProject(notebookDataClient, projectId) : null,
    enabled: Boolean(projectId),
  })

  return {
    title: project.data?.title ?? null,
    ready: !projectId || !project.isPending,
  }
}

function latestVersion(versions: DatasetVersion[] | undefined): string | null {
  return (
    [...(versions ?? [])].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    )[0]?.id ?? null
  )
}

function datasetSection(pathname: string, view: string | undefined): string {
  if (view) return view

  const section = pathname.split('/').filter(Boolean).pop()

  return section === 'rows' || section === 'snapshots' || section === 'compare'
    ? section
    : 'overview'
}

function DatasetArchivedLine({
  canRestore,
  onRestore,
}: {
  canRestore: boolean
  onRestore: () => void
}) {
  return (
    <RecordStateLine
      tone="info"
      action={
        canRestore ? (
          <Button size="sm" onClick={onRestore}>
            {t('data.datasetPage.restoreDataset')}
          </Button>
        ) : null
      }
    >
      {t('data.datasetPage.archivedLine')}
    </RecordStateLine>
  )
}

function datasetTrail(
  dataset: DatasetListRow,
  projectTitle: string | null,
): Crumb[] {
  const projectId = dataset.projectId

  if (!projectId && !dataset.experimentId) {
    return [
      {
        label: t('data.datasetPage.datasets'),
        link: { to: '/datasets' },
      },
      { label: dataset.id, mono: true },
    ]
  }

  const projectCrumbs: Crumb[] = projectId
    ? [
        {
          label: projectTitle ?? t('data.datasetPage.project'),
          link: { to: '/projects/$projectId', params: { projectId } },
        },
      ]
    : []

  const experimentCrumbs: Crumb[] = dataset.experimentId
    ? [
        {
          label: dataset.experimentId,
          mono: true,
          link: {
            to: '/experiments/$expId',
            params: { expId: dataset.experimentId },
          },
        },
      ]
    : []

  return [
    ...projectCrumbs,
    ...experimentCrumbs,
    { label: dataset.id, mono: true },
  ]
}

function datasetTabs({
  rows,
  versionCount,
  current,
  params,
}: {
  rows: number
  versionCount: number
  current: string
  params: { datasetId: string }
}): TabsProps {
  return {
    mode: 'url',
    label: t('data.datasetPage.datasetSections'),
    value: current,
    // Seven tabs don't fit a phone: three stay, the rest go under More.
    phoneKeep: 3,
    items: [
      {
        key: 'overview',
        label: t('data.datasetPage.overview'),
        link: { to: '/datasets/$datasetId', params },
      },
      {
        key: 'rows',
        label: t('data.datasetPage.data'),
        count: rows,
        link: { to: '/datasets/$datasetId/rows', params },
      },
      {
        key: 'snapshots',
        label: t('data.datasetPage.snapshots'),
        count: versionCount,
        link: { to: '/datasets/$datasetId/snapshots', params },
      },
      {
        key: 'compare',
        label: t('data.datasetPage.compare'),
        link: { to: '/datasets/$datasetId/compare', params },
      },
      {
        key: 'imports',
        label: t('data.datasetPage.imports'),
        link: {
          to: '/datasets/$datasetId',
          params,
          search: { view: 'imports' },
        },
      },
      {
        key: 'used-by',
        label: t('data.datasetPage.usedBy'),
        link: {
          to: '/datasets/$datasetId',
          params,
          search: { view: 'used-by' },
        },
      },
      {
        key: 'history',
        label: t('data.datasetPage.history'),
        end: true,
        link: {
          to: '/datasets/$datasetId',
          params,
          search: { view: 'history' },
        },
      },
    ],
  }
}

function DatasetMoreItems({
  dataset,
  exportable,
  canArchive,
  pluginExporters,
  pluginPublishers,
  pipelineRuns,
  latestVersionId,
  onPublish,
  onArchive,
  onMove,
}: {
  dataset: DatasetListRow
  exportable: boolean
  canArchive: boolean
  pluginExporters: ResolvedRunnerPoints['data']['exporters']
  pluginPublishers: ResolvedRunnerPoints['data']['publishers']
  pipelineRuns: ReturnType<typeof useDatasetPipelineRuns>
  latestVersionId: string | null
  onPublish: (publisher: PublisherItem) => void
  onArchive: () => void
  onMove: () => void
}) {
  return (
    <>
      {exportable ? (
        <>
          {/* On a phone the header has room for one button beside the ID. */}
          <DropdownMenuLinkItem
            icon="table"
            className="md:hidden"
            render={
              <Link
                to="/sheets/new"
                search={{
                  dataset: dataset.uuid,
                  returnTo: `/datasets/${dataset.uuid}`,
                }}
              />
            }
          >
            {t('data.datasetPage.openSheet')}
          </DropdownMenuLinkItem>
          <DropdownMenuLinkItem
            icon="chart"
            className="md:hidden"
            render={
              <Link
                to="/analysis/new"
                search={{
                  mode: 'analyse',
                  dataset: dataset.uuid,
                  returnTo: `/datasets/${dataset.uuid}`,
                }}
              />
            }
          >
            {t('data.datasetPage.statistics')}
          </DropdownMenuLinkItem>
          <DropdownMenuLinkItem
            icon="download"
            render={
              <a
                href={`/api/export/dataset/${dataset.uuid}?format=csv`}
                aria-label={t('data.datasetPage.ariaDownloadCsv', {
                  name: dataset.name,
                })}
              >
                {t('data.datasetPage.downloadCsv')}
              </a>
            }
          >
            {t('data.datasetPage.downloadCsv')}
          </DropdownMenuLinkItem>
          {pluginExporters.map((item) => (
            <DropdownMenuLinkItem
              key={item.name}
              icon="download"
              render={
                <a
                  href={`/api/export/dataset/${dataset.uuid}?format=${encodeURIComponent(item.name)}`}
                >
                  {t('plugins.export.download', {
                    name: item.declaration.title,
                    extension: item.declaration.extension,
                  })}
                </a>
              }
            >
              {t('plugins.export.download', {
                name: item.declaration.title,
                extension: item.declaration.extension,
              })}
            </DropdownMenuLinkItem>
          ))}
          {canArchive
            ? pluginPublishers.map((item) => (
                <DropdownMenuItem
                  key={item.name}
                  icon="upload"
                  onClick={() => onPublish(item)}
                >
                  {t('plugins.publish.menu', {
                    name: item.declaration.title,
                  })}
                </DropdownMenuItem>
              ))
            : null}
          <DatasetPipelineMenuItems
            runs={pipelineRuns}
            latestVersionId={latestVersionId}
          />
        </>
      ) : null}
      {canArchive ? (
        <>
          {exportable ? <DropdownMenuSeparator /> : null}
          {dataset.archived ? null : (
            <DropdownMenuItem icon="folder" onClick={() => onMove()}>
              {t('folders.moveTo.menu')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            danger={!dataset.archived}
            onClick={() => onArchive()}
          >
            {dataset.archived
              ? t('data.datasetPage.restoreDataset')
              : t('data.datasetPage.archiveDataset')}
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  )
}

function DatasetActions({
  dataset,
  role,
  exportable,
}: {
  dataset: DatasetListRow
  role: string | null | undefined
  exportable: boolean
}) {
  return (
    <>
      {exportable ? (
        <>
          <DatasetModelUpgrade
            datasetId={dataset.uuid}
            canEdit={hasCapability(role, 'schema.edit')}
          />
          <Button
            className="max-md:hidden"
            nativeButton={false}
            render={
              <Link
                to="/sheets/new"
                search={{
                  dataset: dataset.uuid,
                  returnTo: `/datasets/${dataset.uuid}`,
                }}
              />
            }
          >
            {t('data.datasetPage.openSheet')}
          </Button>
          <Button
            className="max-md:hidden"
            nativeButton={false}
            render={
              <Link
                to="/analysis/new"
                search={{
                  mode: 'analyse',
                  dataset: dataset.uuid,
                  returnTo: `/datasets/${dataset.uuid}`,
                }}
              />
            }
          >
            {t('data.datasetPage.statistics')}
          </Button>
          <Button
            nativeButton={false}
            render={
              <Link
                to="/analysis/new"
                search={{
                  mode: 'chart',
                  dataset: dataset.uuid,
                  returnTo: `/datasets/${dataset.uuid}`,
                }}
              />
            }
          >
            {t('data.datasetPage.chart')}
          </Button>
        </>
      ) : null}
    </>
  )
}

function DatasetUnavailable({
  summaries,
}: {
  summaries: ReturnType<typeof useDatasetSummaries>
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={
          summaries.isLoading
            ? []
            : [
                {
                  label: t('data.datasetPage.datasets'),
                  link: { to: '/datasets' },
                },
              ]
        }
        title={
          summaries.isLoading ? (
            <TitleLoading label={t('data.datasetPage.loadingDataset')} />
          ) : summaries.isError ? (
            t('data.datasetPage.datasetCouldLoaded')
          ) : (
            t('data.datasetPage.datasetFound')
          )
        }
      />
      <RecordUnavailable
        query={summaries}
        what={t('settings.uiKit.recordUnavailable.dataset')}
        back={{
          to: '/datasets',
          label: t('settings.uiKit.recordUnavailable.backToDatasets'),
        }}
      />
    </div>
  )
}

function DatasetSection({
  datasetId,
  view,
}: {
  datasetId: string
  view: DatasetDetailTab | undefined
}) {
  if (view === 'imports') return <DatasetImportsTab datasetId={datasetId} />

  if (view === 'used-by') return <DatasetUsedByTab datasetId={datasetId} />

  if (view === 'history') return <DatasetHistoryTab datasetId={datasetId} />

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <Outlet />
    </div>
  )
}
