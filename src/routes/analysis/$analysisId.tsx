import { t } from '#/copy'
import { listAnalysisVersions } from '#/lib/analysis-versions'
import type { AnalysisVersionWire } from '#/lib/analysis-versions'
import { specSourceDatasetId } from '#/lib/analysis-spec-source'
import { useMemo, useState } from 'react'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  analysisTabItems,
  isAnalysisTab,
} from '#/components/analysis/analysis-tabs'
import type { AnalysisTab } from '#/components/analysis/analysis-tabs'
import {
  AnalysisPanel,
  ChartSettings,
  ChartStack,
  FieldsPane,
} from '#/components/analysis/analysis-document'
import { exclusionCounts } from '#/components/analysis/analysis-exclusions'
import { toast } from '#/components/ui/sonner'
import type { TabsProps } from '#/components/ui/tabs'
import {
  ANALYSIS_MAX_CHARTS,
  nextChart,
  withYColumn,
} from '#/lib/analysis-charts'
import type {
  ChartColumn,
  ChartSpec,
  MaterialisedChart,
} from '#/lib/chart-spec'
import { PageHeader, InspectorSection, Muted } from '#/components/ui/layout'
import { RecordPage } from '#/components/record-page/record-page'
import type { RecordFact } from '#/components/record-page/record-page'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { RecordSide } from '#/components/record-page/record-side-panel'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { Notice } from '#/components/ui/alert'
import { Status } from '#/components/ui/status'
import { ShortOnPhone } from '#/components/ui/short-on-phone'
import { Button, buttonVariants } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { resolveChartDataset, materialiseLiveChart } from '#/lib/chart-data'
import type { ResolvedDataset } from '#/lib/chart-data'
import {
  analysisStudioDataClient,
  analysisStudioQueryKeys,
  fetchAnalysisViewCitations,
  fetchAnalysisViewSourceStatus,
  updateAnalysisView,
  validateAnalysisSpec,
} from '#/lib/analysis-studio-data'
import type {
  AnalysisViewCitation,
  AnalysisViewSourceStatus,
  AnalysisViewWire,
} from '#/lib/analysis-studio-data'
import { DuplicateAnalysisDialog } from '#/components/analysis/duplicate-analysis-dialog'
import { CitationList } from '#/components/viz/citation-list'
import { resolveIdentifierParam } from '#/lib/identifier-resolution'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { analysisTrail, useAnalysisPlace } from './-analysis-trail'
import { SavedStatisticPage } from './-saved-statistic-page'
import {
  analysisDefinitionQueryKeys,
  fetchAnalysisDefinitions,
} from '#/lib/analysis-definitions-data'
import { formatDate } from '#/lib/format-date'

export const Route = createFileRoute('/analysis/$analysisId')({
  beforeLoad: async ({ context: rootContext, params, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    await resolveIdentifierParam({
      entity: 'analysis',
      ref: params.analysisId,
      href: location.href,
    })

    return { context }
  },
  component: AnalysisPage,
})

type AnalysisSpecCheck = ReturnType<typeof validateAnalysisSpec>

function AnalysisSourceStatus({
  statusQuery,
  status,
}: {
  statusQuery: { isPending: boolean }
  status: AnalysisViewSourceStatus | null
}) {
  return (
    <span className="text-fg">
      {statusQuery.isPending ? (
        <Status tone="progress">
          {t('data.analysisPage.checkingSources')}
        </Status>
      ) : !status ? (
        <Status tone="none">
          {t('data.analysisPage.sourceCheckUnavailable')}
        </Status>
      ) : status.state === 'stale' ? (
        <Status tone="warn">{t('data.analysisPage.sourcesChanged')}</Status>
      ) : (
        <Status tone="ok">{t('data.analysisPage.upDate')}</Status>
      )}
    </span>
  )
}

function analysisFacts(version: number, updatedAt: string): RecordFact[] {
  return [
    { label: t('data.analysisPage.savedVersion'), value: version },
    {
      label: '',
      value: t('data.analysisPage.updated', { slice: formatDate(updatedAt) }),
    },
  ]
}

function useRerun(analysisId: string): () => void {
  const queryClient = useQueryClient()

  return () => {
    void queryClient.invalidateQueries({
      queryKey: ['ui-port', 'analysis'],
    })
    void queryClient.invalidateQueries({
      queryKey: analysisStudioQueryKeys.sourceStatus(analysisId),
    })
    toast(t('data.analysisPage.reRunningCurrentData'))
  }
}

function AnalysisActions({
  analysisId,
  view,
  datasetId,
  dirty,
  savePending,
  onSave,
}: {
  analysisId: string
  view: AnalysisViewWire
  datasetId: string | null
  dirty: boolean
  savePending: boolean
  onSave: () => void
}) {
  const rerun = useRerun(analysisId)

  return (
    <>
      <Button icon="play" className="max-md:hidden" onClick={rerun}>
        {t('data.analysisPage.reRun')}
      </Button>
      <Link
        to="/analysis/new"
        search={{ view: view.id, dataset: datasetId ?? undefined }}
        className={buttonVariants({
          variant: dirty ? 'secondary' : 'primary',
        })}
        aria-label={t('data.analysisPage.editStudio')}
      >
        <ShortOnPhone
          short={t('common.actions.edit')}
          full={t('data.analysisPage.editStudio')}
        />
      </Link>
      {dirty ? (
        <Button variant="primary" disabled={savePending} onClick={onSave}>
          {t('data.analysisPage.saveV', { value: view.version + 1 })}
        </Button>
      ) : null}
    </>
  )
}

function AnalysisMore({
  analysisId,
  datasetId,
  onDuplicate,
}: {
  analysisId: string
  datasetId: string | null
  onDuplicate: () => void
}) {
  const rerun = useRerun(analysisId)

  return (
    <>
      <DropdownMenuItem icon="play" className="md:hidden" onClick={rerun}>
        {t('data.analysisPage.reRun')}
      </DropdownMenuItem>
      <DropdownMenuItem
        icon="link"
        onClick={() => {
          void Promise.resolve()
            .then(() => navigator.clipboard.writeText(window.location.href))
            .then(() => toast(t('data.analysisPage.linkCopied')))
            .catch(() => toast.error(t('data.analysisPage.couldCopyLink')))
        }}
      >
        {t('common.actions.share')}
      </DropdownMenuItem>
      {datasetId ? (
        <DropdownMenuItem onClick={onDuplicate}>
          {t('data.analysisPage.runOtherData')}
        </DropdownMenuItem>
      ) : null}
    </>
  )
}

function SourceStateLines({
  movedSources,
  status,
  checkError,
}: {
  movedSources: AnalysisViewSourceStatus['sources']
  status: AnalysisViewSourceStatus | null
  checkError: Error | null
}) {
  const lines = [
    ...movedSources.map((item) => (
      <RecordStateLine key={item.datasetId} tone="warn">
        {item.detail}
      </RecordStateLine>
    )),
    ...(checkError
      ? [
          <RecordStateLine key="check" tone="warn">
            {t('data.analysisPage.canonicalSourceCheckCould', {
              error: String(checkError),
            })}
          </RecordStateLine>,
        ]
      : []),
    ...(status?.acknowledged
      ? [
          <RecordStateLine key="acknowledged" tone="info">
            {t('data.analysisPage.keepingPinnedVersionsAcknowledged', {
              slice: status.acknowledged.at.slice(0, 10),
              viewVersion: status.acknowledged.viewVersion,
            })}
          </RecordStateLine>,
        ]
      : []),
    ...(status && status.citedByCount > 0
      ? [
          <RecordStateLine key="cited" tone="info">
            {t('data.analysisPage.citedByRecords', {
              count: status.citedByCount,
            })}
          </RecordStateLine>,
        ]
      : []),
  ]

  return lines.length === 0 ? null : (
    <div className="flex flex-col gap-1">{lines}</div>
  )
}

function ChartDiagnostics({
  specCheck,
  materialised,
}: {
  specCheck: AnalysisSpecCheck | null
  materialised: {
    rows: unknown[]
    series: unknown[]
    droppedPoints: number
  } | null
}) {
  const seen = new Map<string, number>()

  const errors = (specCheck && !specCheck.ok ? specCheck.errors : [])
    .slice(0, 5)
    .map((message) => {
      const count = seen.get(message) ?? 0
      seen.set(message, count + 1)

      return { key: count === 0 ? message : `${message}#${count}`, message }
    })

  return (
    <div className="flex flex-col gap-1">
      {specCheck && !specCheck.ok ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-label">
          {errors.map(({ key, message }) => (
            <li key={key} className="text-warning-text">
              {message}
            </li>
          ))}
        </ul>
      ) : (
        <Status tone="ok">{t('data.analysisPage.specValid')}</Status>
      )}
      {materialised ? (
        <Muted>
          {[
            t('data.analysisPage.rowsPlotted', {
              count: materialised.rows.length,
            }),
            t('data.analysisPage.seriesPlotted', {
              count: materialised.series.length,
            }),
            materialised.droppedPoints
              ? t('data.analysisPage.pointsDropped', {
                  count: materialised.droppedPoints,
                })
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Muted>
      ) : null}
    </div>
  )
}

function AnalysisDocument({
  tab,
  charts,
  selected,
  onSelect,
  dataset,
  datasetLoading,
  title,
  version,
  updatedAt,
  earlier,
  savedCharts,
  specOk,
  specCheck,
  materialised,
  onAddChart,
  onRestore,
}: {
  tab: AnalysisViewTab
  charts: ChartSpec[]
  selected: number
  onSelect: (index: number) => void
  dataset: ResolvedDataset | null
  datasetLoading: boolean
  title: string
  version: number
  updatedAt: string
  earlier: AnalysisVersionWire[]
  savedCharts: ChartSpec[]
  specOk: boolean
  specCheck: AnalysisSpecCheck | null
  materialised: MaterialisedChart | null
  onAddChart: (() => void) | null
  onRestore: (charts: ChartSpec[]) => void
}) {
  if (tab !== 'chart') {
    return (
      <div className="min-h-0 min-w-0 flex-1 overflow-auto px-4 py-2 md:px-6">
        <AnalysisPanel
          tab={tab}
          charts={charts}
          dataset={dataset}
          version={version}
          updatedAt={updatedAt}
          earlier={earlier}
          savedCharts={savedCharts}
          onRestore={onRestore}
          diagnostics={
            <ChartDiagnostics
              specCheck={specCheck ?? null}
              materialised={materialised}
            />
          }
        />
      </div>
    )
  }

  return (
    <>
      <FieldsPane dataset={dataset} charts={charts} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto px-4 py-4 md:px-6">
        {specOk ? (
          <ChartStack
            charts={charts}
            selected={Math.min(selected, charts.length - 1)}
            onSelect={onSelect}
            dataset={dataset}
            loading={datasetLoading}
            title={title}
            onAdd={onAddChart}
          />
        ) : (
          <Notice tone="warn" title={t('data.analysisPage.savedSpecValid')}>
            {t('data.analysisPage.openStudioRepairStored')}
          </Notice>
        )}
      </div>
    </>
  )
}

type AnalysisViewTab = 'chart' | AnalysisTab

function AnalysisSide({
  charts,
  selected,
  columns,
  editable,
  flagged,
  citations,
  citationsLoading,
  citationsError,
  onYChange,
  onRemove,
}: {
  charts: ChartSpec[]
  selected: number
  columns: ChartColumn[]
  editable: boolean
  flagged: { values: number; rows: number }
  citations: AnalysisViewCitation[]
  citationsLoading: boolean
  citationsError: string | null
  onYChange: (column: ChartColumn) => void
  onRemove: (() => void) | null
}) {
  return (
    <RecordSide
      extra={
        <>
          <ChartSettings
            charts={charts}
            selected={Math.min(selected, charts.length - 1)}
            columns={columns}
            editable={editable}
            onYChange={(columnId) => {
              const column = columns.find((c) => c.id === columnId)

              if (column) onYChange(column)
            }}
            onRemove={onRemove}
          />
          <InspectorSection title={t('data.analysisPage.exclusions')}>
            <Muted>
              {flagged.values === 0
                ? t('data.analysisPage.flaggedValuesFieldsThese')
                : t('data.analysisPage.flaggedLeftOutEvery', {
                    count: flagged.values,
                    rows: t('common.counts.rows', { count: flagged.rows }),
                  })}
            </Muted>
          </InspectorSection>
          <InspectorSection title={t('data.analysisPage.usedIn')}>
            <CitationList
              citations={citations}
              loading={citationsLoading}
              error={citationsError}
            />
            <Muted className="mt-1">
              {t('data.analysisPage.embeddedFiguresUpdateWhen')}
            </Muted>
          </InspectorSection>
        </>
      }
    />
  )
}

function useAnalysisView(analysisId: string) {
  const viewQuery = useQuery({
    queryKey: ['ui-port', 'analysis', 'view', analysisId],
    queryFn: () =>
      analysisStudioDataClient
        .list<AnalysisViewWire>(
          'analysis_views',
          `?id=eq.${encodeURIComponent(analysisId)}&limit=1`,
        )
        .then((rows) => rows[0] ?? null),
  })

  const view = viewQuery.data

  const datasetQuery = useQuery({
    queryKey: ['ui-port', 'analysis', 'dataset', view?.id, view?.version],
    queryFn: () =>
      resolveChartDataset(analysisStudioDataClient, view!.charts[0]),
    enabled: Boolean(view),
  })

  const queryClient = useQueryClient()

  const versionsQuery = useQuery({
    queryKey: ['ui-port', 'analysis', 'versions', view?.id, view?.version],
    queryFn: () => listAnalysisVersions(analysisStudioDataClient, view!.id),
    enabled: Boolean(view),
  })

  const [edited, setEdited] = useState<ChartSpec[] | null>(null)
  const [selected, setSelected] = useState(0)
  const base = useMemo(() => (view ? view.charts : []), [view])
  const charts = edited ?? base

  const dirty =
    edited !== null && JSON.stringify(edited) !== JSON.stringify(base)

  const columns = datasetQuery.data?.source.columns ?? []

  const save = useMutation({
    mutationFn: () =>
      updateAnalysisView(analysisStudioDataClient, view!.id, {
        name: view!.name,
        charts,
        source_revisions: view!.source_revisions,
        export_settings: view!.export_settings,
      }),
    onSuccess: async (saved) => {
      setEdited(null)
      await queryClient.invalidateQueries({
        queryKey: ['ui-port', 'analysis', 'view', analysisId],
      })
      toast.success(t('data.analysisPage.savedV', { version: saved.version }))
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : String(error)),
  })

  const flagged = exclusionCounts(datasetQuery.data ?? null, charts)

  const specCheck = useMemo(
    () => (view ? validateAnalysisSpec(view.charts[0]) : null),
    [view],
  )

  const materialised = useMemo(
    () =>
      view && specCheck?.ok
        ? materialiseLiveChart(view.charts[0], datasetQuery.data ?? null)
        : null,
    [view, specCheck, datasetQuery.data],
  )

  const statusQuery = useQuery({
    queryKey: analysisStudioQueryKeys.sourceStatus(analysisId),
    queryFn: () =>
      fetchAnalysisViewSourceStatus(analysisStudioDataClient, analysisId),
    enabled: Boolean(view),
    staleTime: 5_000,
  })

  const citationsQuery = useQuery({
    queryKey: analysisStudioQueryKeys.citations(analysisId),
    queryFn: () =>
      fetchAnalysisViewCitations(analysisStudioDataClient, analysisId),
    enabled: Boolean(view),
    staleTime: 5_000,
  })

  const place = useAnalysisPlace(
    (view ? specSourceDatasetId(view.charts[0]) : null) ?? null,
  )

  const status = statusQuery.data ?? null

  const movedSources =
    status?.sources.filter((item) => item.status !== 'current') ?? []

  const addChart =
    charts.length < ANALYSIS_MAX_CHARTS && nextChart(charts, columns)
      ? () => {
          const next = nextChart(charts, columns)

          if (!next) return
          setEdited([...charts, next])
          setSelected(charts.length)
        }
      : null

  return {
    view,
    viewQuery,
    datasetQuery,
    versionsQuery,
    edited,
    setEdited,
    selected,
    setSelected,
    base,
    charts,
    dirty,
    columns,
    save,
    flagged,
    specCheck,
    materialised,
    statusQuery,
    citationsQuery,
    place,
    status,
    movedSources,
    addChart,
  }
}

function AnalysisMissing({ loading }: { loading: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          {
            label: t('data.analysisPage.analysis'),
            link: { to: '/analysis' },
          },
        ]}
        title={
          loading
            ? t('data.analysisPage.loadingAnalysis')
            : t('data.analysisPage.analysisFound')
        }
      />
      {loading ? null : (
        <div className="px-4 py-4 md:px-6">
          <EmptyState
            icon="chart"
            title={t('data.analysisPage.analysisDoesExist')}
            description={t('data.analysisPage.mayHaveBeenDeleted')}
            action={
              <Button nativeButton={false} render={<Link to="/analysis/new" />}>
                {t('data.analysisPage.openStudio')}
              </Button>
            }
          />
        </div>
      )}
    </div>
  )
}

function AnalysisPage() {
  const { analysisId } = Route.useParams()
  const { context } = Route.useRouteContext()

  const definitions = useQuery({
    queryKey: analysisDefinitionQueryKeys.all,
    queryFn: () => fetchAnalysisDefinitions(),
    staleTime: 10_000,
  })

  const statistic = definitions.data?.find((row) => row.id === analysisId)

  if (statistic) {
    return (
      <SavedStatisticPage
        key={statistic.id}
        statistic={statistic}
        workspaceId={context.workspace?.id ?? ''}
        userId={context.user.id}
      />
    )
  }

  return <AnalysisView definitionsPending={definitions.isPending} />
}

type SideEditArgs = {
  charts: ChartSpec[]
  selected: number
  setEdited: (charts: ChartSpec[]) => void
  setSelected: (index: number) => void
}

function sideEdits({ charts, selected, setEdited, setSelected }: SideEditArgs) {
  const removable = selected > 0 && charts.length > 1

  return {
    onYChange: (column: ChartColumn) => {
      const at = Math.min(selected, charts.length - 1)
      setEdited(charts.map((c, i) => (i === at ? withYColumn(c, column) : c)))
    },
    onRemove: removable
      ? () => {
          setEdited(charts.filter((_, i) => i !== selected))
          setSelected(0)
        }
      : null,
  }
}

function analysisViewTabs(
  tab: AnalysisViewTab,
  setTab: (tab: AnalysisViewTab) => void,
  rowCount: number,
  version: number,
): TabsProps {
  return {
    mode: 'state',
    label: t('data.analysisDocument.analysisDetail'),
    value: tab,
    onValueChange: (next) => {
      if (next === 'chart' || isAnalysisTab(next)) setTab(next)
    },
    items: [
      { key: 'chart', label: t('data.analysisPage.chartTab') },
      ...analysisTabItems(rowCount, version),
    ],
  }
}

type AnalysisPage = ReturnType<typeof useAnalysisView>

function AnalysisSideConnected({ page }: { page: AnalysisPage }) {
  const { charts, selected, columns, flagged, specCheck, citationsQuery } = page

  return (
    <AnalysisSide
      charts={charts}
      selected={selected}
      columns={columns}
      editable={specCheck?.ok === true}
      flagged={flagged}
      citations={citationsQuery.data ?? []}
      citationsLoading={citationsQuery.isLoading}
      citationsError={
        citationsQuery.error ? String(citationsQuery.error) : null
      }
      {...sideEdits({
        charts,
        selected,
        setEdited: page.setEdited,
        setSelected: page.setSelected,
      })}
    />
  )
}

function DuplicateOverlay({
  view,
  open,
  onOpenChange,
}: {
  view: NonNullable<AnalysisPage['view']>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { context } = Route.useRouteContext()

  if (!open) return null

  return (
    <DuplicateAnalysisDialog
      view={view}
      workspaceId={context.workspace?.id ?? ''}
      userId={context.user.id}
      open
      onOpenChange={onOpenChange}
    />
  )
}

function AnalysisView({ definitionsPending }: { definitionsPending: boolean }) {
  const { analysisId } = Route.useParams()
  const [duplicating, setDuplicating] = useState(false)
  const [tab, setTab] = useState<AnalysisViewTab>('chart')
  const page = useAnalysisView(analysisId)

  const {
    view,
    viewQuery,
    datasetQuery,
    versionsQuery,
    setEdited,
    selected,
    setSelected,
    base,
    charts,
    dirty,
    save,
    specCheck,
    materialised,
    statusQuery,
    place,
    status,
    movedSources,
    addChart,
  } = page

  if (!view) {
    return (
      <AnalysisMissing loading={viewQuery.isLoading || definitionsPending} />
    )
  }

  const datasetId = specSourceDatasetId(view.charts[0])

  return (
    <RecordPage
      recordId={null}
      trail={analysisTrail({
        place,
        label: view.display_id ?? `v${view.version}`,
      })}
      title={view.name}
      identifier={view.display_id ?? `v${view.version}`}
      statusSlot={
        <AnalysisSourceStatus statusQuery={statusQuery} status={status} />
      }
      facts={analysisFacts(view.version, view.updated_at)}
      actions={
        <AnalysisActions
          analysisId={analysisId}
          view={view}
          datasetId={datasetId ?? null}
          dirty={dirty}
          savePending={save.isPending}
          onSave={() => save.mutate()}
        />
      }
      favourite={{ kind: 'analysis_view', objectId: view.id }}
      more={
        <AnalysisMore
          analysisId={analysisId}
          datasetId={datasetId ?? null}
          onDuplicate={() => setDuplicating(true)}
        />
      }
      stateLine={
        <SourceStateLines
          movedSources={movedSources}
          status={status}
          checkError={statusQuery.error ?? null}
        />
      }
      tabs={analysisViewTabs(
        tab,
        setTab,
        datasetQuery.data?.rows.length ?? 0,
        view.version,
      )}
      sideLabel={t('data.analysisPage.ariaAnalysisDetails')}
      side={<AnalysisSideConnected page={page} />}
      overlays={
        <DuplicateOverlay
          view={view}
          open={duplicating}
          onOpenChange={setDuplicating}
        />
      }
      flush
      fill
    >
      <AnalysisDocument
        tab={tab}
        charts={charts}
        selected={selected}
        onSelect={setSelected}
        dataset={datasetQuery.data ?? null}
        datasetLoading={datasetQuery.isLoading}
        title={view.name}
        version={view.version}
        updatedAt={view.updated_at}
        earlier={versionsQuery.data ?? []}
        savedCharts={base}
        specOk={specCheck?.ok === true}
        specCheck={specCheck ?? null}
        materialised={materialised}
        onAddChart={addChart}
        onRestore={(restored) => {
          setEdited(restored)
          setSelected(0)
          toast.message(t('data.analysisPage.loadedEarlierChartsSave'))
        }}
      />
    </RecordPage>
  )
}
