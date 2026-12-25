import { filterParamSchema } from '#/lib/list-filter'
import type { FilterParam } from '#/lib/search-filter'
import { useRowFilter } from '#/components/inventory/row-filter'
import { t } from '#/copy'
import {
  emptyCopyFor,
  kindLabel,
  statisticSummary,
} from '../-analysis-list-model'
import type { AnalysisRow } from '../-analysis-list-model'
import { useListArrange } from '#/components/inventory/list-arrange'
import { ownerColumn, updatedColumn } from '#/components/inventory/list-columns'
import {
  AnalysisInspector,
  AnalysisListBody,
  AnalysisReadOnlyNote,
} from '../-analysis-list-parts'
import { hasCapability } from '#/lib/capability'
import { specSourceDatasetId } from '#/lib/analysis-spec-source'
import { useMemo, useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { useOpenRow } from '#/components/workspace/workspace-navigation'

import { PageHeader } from '#/components/ui/layout'
import {
  ListFooter,
  ListHeader,
  ListToolbar,
  hiddenCount,
} from '#/components/inventory/list'
import { EmptyState } from '#/components/ui/empty-state'
import { Tabs } from '#/components/ui/tabs'
import { useRowFocus } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { useUserNames } from '#/lib/user-names'
import { createDataClient } from '#/lib/data-client'
import {
  analysisStudioQueryKeys,
  fetchAnalysisViews,
} from '#/lib/analysis-studio-data'
import type { AnalysisViewWire } from '#/lib/analysis-studio-data'
import type { AnalysisDefinitionWire } from '#/lib/analysis-definitions-data'
import {
  analysisDefinitionQueryKeys,
  fetchAnalysisDefinitions,
} from '#/lib/analysis-definitions-data'
import { fetchDatasetSummaries } from '#/lib/dataset-explorer-data'
import { notebookDataClient } from '#/lib/notebook-data'

export const Route = createFileRoute('/analysis/')({
  validateSearch: (search): AnalysisSearch =>
    analysisSearchSchema.parse(search),
  component: AnalysisHome,
})

const client = createDataClient()

interface AnalysisSearch {
  tab?: 'mine' | 'cited' | 'drafts'
  q?: string
  state?: 'denied'
  filter?: FilterParam
}

const analysisSearchSchema = z.object({
  tab: z.enum(['mine', 'cited', 'drafts']).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  state: z.literal('denied').optional().catch(undefined),
  filter: filterParamSchema,
})

function viewRow(view: AnalysisViewWire): AnalysisRow {
  return {
    id: view.id,
    kind: 'chart',
    identifier: view.display_id ?? view.id.slice(0, 8),
    citeKey: view.display_id ?? '',
    name: view.name,
    detail: view.charts[0].type,
    ownerId: view.owner_user_id,
    version: view.version,
    updatedAt: view.updated_at,
    datasetId: specSourceDatasetId(view.charts[0]),
  }
}

function definitionRow(saved: AnalysisDefinitionWire): AnalysisRow {
  const summary = statisticSummary(saved)

  return {
    id: saved.id,
    kind: 'statistics',
    identifier: saved.display_id ?? saved.id.slice(0, 8),
    citeKey: saved.id,
    name: saved.name,
    detail: summary.kindLabel,
    ownerId: saved.owner_user_id,
    version: saved.version,
    updatedAt: saved.updated_at,
    datasetId: summary.datasetId,
  }
}

function analysisHref(row: AnalysisRow) {
  return `/analysis/${encodeURIComponent(row.id)}`
}

function RowLink({
  row,
  className,
  children,
  onOpen,
}: {
  row: AnalysisRow
  className?: string
  children: React.ReactNode
  onOpen: (row: AnalysisRow, event: React.MouseEvent) => void
}) {
  return (
    <Link
      to="/analysis/$analysisId"
      params={{ analysisId: row.id }}
      className={className}
      onClick={(event) => onOpen(row, event)}
    >
      {children}
    </Link>
  )
}

/** Nothing to count until the lists have loaded, so a tab never says 0 early. */
function loadedRows<T>(rows: readonly T[], loaded: boolean) {
  return loaded ? rows : undefined
}

function countOf<T>(
  rows: readonly T[] | undefined,
  belongs: (row: T) => boolean = () => true,
) {
  return rows?.filter(belongs).length
}

function AnalysisHome() {
  const { tab, q, state } = Route.useSearch()
  const navigate = useNavigate()

  const openAnalysis = useOpenRow<AnalysisRow>(
    navigate,
    analysisHref,
    (row) => row.name,
  )

  const { context } = Route.useRouteContext()
  const canWrite = hasCapability(context.workspace?.role, 'record.create')
  const userId = context.user.id
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const views = useQuery({
    queryKey: analysisStudioQueryKeys.views,
    queryFn: () => fetchAnalysisViews(client),
    staleTime: 10_000,
  })

  const definitions = useQuery({
    queryKey: analysisDefinitionQueryKeys.all,
    queryFn: () => fetchAnalysisDefinitions(),
    staleTime: 10_000,
  })

  const datasets = useQuery({
    queryKey: analysisStudioQueryKeys.datasets,
    queryFn: () => fetchDatasetSummaries(),
    staleTime: 30_000,
  })

  const citations = useQuery({
    queryKey: ['ui-port', 'analysis', 'cited'],
    queryFn: () =>
      notebookDataClient.list<{ target_identifier: string }>(
        'record_links',
        '?link_type=eq.analysis&select=target_identifier',
      ),
  })

  const citedIds = useMemo<Set<string>>(
    () =>
      new Set(
        (citations.data ?? []).map(
          (c: { target_identifier: string }) => c.target_identifier,
        ),
      ),
    [citations.data],
  )

  const rows = useMemo<AnalysisRow[]>(
    () =>
      [
        ...(views.data ?? []).map(viewRow),
        ...(definitions.data ?? []).map(definitionRow),
      ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [views.data, definitions.data],
  )

  const names = useUserNames(rows.map((r) => r.ownerId).filter(Boolean))

  const columns = useMemo<RegistryColumn<AnalysisRow>[]>(
    () => [
      {
        id: 'identifier',
        header: 'ID',
        accessorFn: (a) => a.identifier,
        cell: ({ row }) => (
          <RowLink row={row.original} className="mono" onOpen={openAnalysis}>
            {row.original.identifier}
          </RowLink>
        ),
      },
      {
        id: 'name',
        header: t('data.analysisList.name'),
        size: 240,
        accessorFn: (a) => a.name,
        cell: ({ row }) => (
          <RowLink row={row.original} onOpen={openAnalysis}>
            {row.original.name}
          </RowLink>
        ),
      },
      {
        id: 'kind',
        header: t('data.analysisList.kind'),
        size: 200,
        accessorFn: kindLabel,

        cell: ({ row }) => <span>{kindLabel(row.original)}</span>,
      },
      {
        id: 'source',
        header: t('data.analysisList.source'),
        size: 220,
        accessorFn: (a) =>
          (datasets.data ?? []).find((dataset) => dataset.id === a.datasetId)
            ?.name ?? '',
        meta: { cellClassName: 'text-fg-muted' },
        cell: ({ row }) =>
          (datasets.data ?? []).find(
            (dataset) => dataset.id === row.original.datasetId,
          )?.name ?? '—',
      },
      ownerColumn((a) => a.ownerId, names.userLabel),
      updatedColumn((a) => a.updatedAt),
    ],
    [datasets.data, names, openAnalysis],
  )

  const { rowSelection, onRowSelectionChange } = useRowFocus(
    selectedId,
    setSelectedId,
  )

  const datasetName = (id: string | undefined) =>
    (datasets.data ?? []).find((d) => d.id === id)?.name ?? '—'

  const needle = (q ?? '').trim().toLowerCase()

  const inTabRows = useMemo(
    () =>
      rows.filter((v) => {
        if (tab === 'mine' && v.ownerId !== userId) return false

        if (tab === 'cited' && !citedIds.has(v.citeKey)) return false

        if (tab === 'drafts' && v.version > 1) return false

        if (
          needle &&
          !`${v.identifier} ${v.name} ${kindLabel(v)} ${v.datasetId ?? ''}`
            .toLowerCase()
            .includes(needle)
        )
          return false

        return true
      }),

    [rows, tab, needle, userId, citedIds],
  )

  const { filter, rows: visible } = useRowFilter(inTabRows, rows)
  const arrange = useListArrange({ rows: visible, columns })

  const selected = visible.find((v) => v.id === selectedId) ?? null

  const counted = loadedRows(rows, views.isSuccess && definitions.isSuccess)
  const emptyCopy = emptyCopyFor(needle, rows.length, tab)

  if (state === 'denied') {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader title={t('data.analysisList.analysis')} />
        <div className="px-4 py-5 md:px-6">
          <EmptyState
            icon="lock"
            title={t('data.analysisList.donTHaveAccess')}
            description={t('data.analysisList.workspaceRoleDoesnT')}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListHeader
          title={t('data.analysisList.analysis')}
          actions={<AnalysisReadOnlyNote canWrite={canWrite} />}
          tabs={
            <Tabs
              mode="url"
              label={t('data.analysisList.analysisLists')}
              keepFilter
              value={tab ?? 'all'}
              items={[
                {
                  key: 'all',
                  label: t('data.analysisList.all'),
                  count: countOf(counted),
                  link: { to: '/analysis', search: { q } },
                },
                {
                  key: 'mine',
                  label: t('data.analysisList.mine'),
                  count: countOf(counted, (v) => v.ownerId === userId),
                  link: { to: '/analysis', search: { tab: 'mine', q } },
                },
                {
                  key: 'cited',
                  label: t('data.analysisList.citedRecords'),
                  count: countOf(counted, (v) => citedIds.has(v.citeKey)),
                  link: { to: '/analysis', search: { tab: 'cited', q } },
                },
                {
                  key: 'drafts',
                  label: t('data.analysisList.drafts'),
                  count: countOf(counted, (v) => v.version <= 1),
                  link: { to: '/analysis', search: { tab: 'drafts', q } },
                },
              ]}
            />
          }
        />
        <ListToolbar
          q={q}
          label={t('data.analysisList.searchAnalyses')}
          filter={filter}
          placeholder={t('data.analysisList.placeholderSearchAnalysesIdName')}
          arrange={arrange}
          onSearch={(next) =>
            void navigate({
              to: '/analysis',
              search: { tab, q: next || undefined },
              replace: true,
            })
          }
        />

        <AnalysisListBody
          failure={
            views.error ??
            definitions.error ??
            (tab === 'cited' ? citations.error : null)
          }
          onRetry={() => {
            void views.refetch()
            void definitions.refetch()
            void citations.refetch()
          }}
          isPending={
            views.isPending ||
            definitions.isPending ||
            (tab === 'cited' && citations.isPending)
          }
          visible={visible}
          grid={arrange.grid}
          columns={columns}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          openAnalysis={openAnalysis}
          datasetName={datasetName}
          emptyCopy={emptyCopy}
          needle={needle}
          tab={tab}
        />
        <ListFooter hidden={hiddenCount(inTabRows.length, visible.length)} />
      </div>
      <AnalysisInspector selected={selected} datasetName={datasetName} />
    </div>
  )
}
