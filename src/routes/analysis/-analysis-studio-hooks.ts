import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'

import { toast } from '#/components/ui/sonner'
import { usePaneContext } from '#/components/workspace/workspace-navigation'
import { t } from '#/copy'
import {
  analysisStudioDataClient,
  analysisStudioQueryKeys,
  captureSourceRevisions,
  deleteAnalysisView,
  fetchAnalysisViewCitations,
  fetchAnalysisViewSourceStatus,
  fetchAnalysisViews,
  fetchDatasetSummaries,
  materialiseAnalysisChart,
  materialiseAnalysisFacets,
  resolveAnalysisViewSources,
  saveAnalysisView,
} from '#/lib/analysis-studio-data'
import type {
  AnalysisSourceResolution,
  AnalysisViewWire,
  ExportSettings,
} from '#/lib/analysis-studio-data'
import {
  materialiseLiveChart,
  toCanonicalDatasetSource,
  useLiveChartDataset,
} from '#/lib/chart-data'
import type { ChartSpec, MaterialisedChart } from '#/lib/chart-spec'
import { DataClientError } from '#/lib/data-client'
import type { CanonicalDatasetWire } from '#/lib/dataset-explorer-data'
import { usePendingEdit } from '#/lib/pending-edits'
import { returnLabel } from '#/lib/return-to'

export interface AnalysisStudioSearch {
  dataset?: string
  snapshot?: string
  x?: string
  y?: string
  view?: string
  mode?: string
  definition?: string
  experiment?: string
  returnTo?: string
}

export function missingDatasetChart(): MaterialisedChart {
  return {
    state: { kind: 'missing_dataset' as const },
    columns: [],
    rows: [],
    series: [],
    xLabel: 'x',
    yLabel: 'y',
    xUnit: undefined,
    yUnit: undefined,
    droppedPoints: 0,
  }
}

export function chartsToSave(
  views: readonly AnalysisViewWire[],
  viewId: string | null,
  spec: ChartSpec,
): ChartSpec[] {
  const existing = viewId ? views.find((v) => v.id === viewId) : undefined

  return [spec, ...(existing?.charts.slice(1) ?? [])]
}

export function useAnalysisStudioReads() {
  const summariesQuery = useQuery({
    queryKey: analysisStudioQueryKeys.datasets,
    queryFn: () => fetchDatasetSummaries(),
    staleTime: 30_000,
  })

  const datasets = useMemo(
    () => summariesQuery.data ?? [],
    [summariesQuery.data],
  )

  const viewsQuery = useQuery({
    queryKey: analysisStudioQueryKeys.views,
    queryFn: () => fetchAnalysisViews(analysisStudioDataClient),
    staleTime: 10_000,
  })

  const views = useMemo(() => viewsQuery.data ?? [], [viewsQuery.data])

  return { summariesQuery, viewsQuery, datasets, views }
}

export function useAnalysisStudioSources({
  datasets,
  selectedDatasetId,
}: {
  datasets: CanonicalDatasetWire[]
  selectedDatasetId: string | null
}) {
  const selectedDataset = useMemo(
    () => datasets.find((d) => d.id === selectedDatasetId) ?? null,
    [datasets, selectedDatasetId],
  )

  const selectedSource = useMemo(
    () => (selectedDataset ? toCanonicalDatasetSource(selectedDataset) : null),
    [selectedDataset],
  )

  const sources = useMemo(
    () => datasets.map(toCanonicalDatasetSource),
    [datasets],
  )

  return { selectedDataset, selectedSource, sources }
}

export function useAnalysisStudioChartData({
  spec,
}: {
  spec: ChartSpec | null
}) {
  const { datasetQuery } = useLiveChartDataset(spec)

  const liveMaterialised = useMemo(
    () =>
      spec
        ? materialiseLiveChart(spec, datasetQuery.data ?? null)
        : missingDatasetChart(),
    [spec, datasetQuery.data],
  )

  const analysisMaterialised = useMemo(() => {
    if (!spec || !datasetQuery.data) return liveMaterialised

    const chart = materialiseAnalysisChart(
      spec,
      datasetQuery.data.source.columns,
      datasetQuery.data.rows,
      datasetQuery.data.flags ?? [],
    )

    return liveMaterialised.limitNotes
      ? { ...chart, limitNotes: liveMaterialised.limitNotes }
      : chart
  }, [spec, datasetQuery.data, liveMaterialised])

  const analysisFacets = useMemo(() => {
    if (!spec || !datasetQuery.data || !spec.fields.facet) {
      return { panels: [], total: 0 }
    }

    return materialiseAnalysisFacets(
      spec,
      datasetQuery.data.source.columns,
      datasetQuery.data.rows,
      datasetQuery.data.flags ?? [],
    )
  }, [spec, datasetQuery.data])

  return {
    datasetQuery,
    liveMaterialised,
    analysisMaterialised,
    analysisFacets,
  }
}

export function useAnalysisStudioSourceStatus({
  selectedViewId,
}: {
  selectedViewId: string | null
}) {
  const queryClient = useQueryClient()

  const sourceStatusQuery = useQuery({
    queryKey: selectedViewId
      ? analysisStudioQueryKeys.sourceStatus(selectedViewId)
      : ['analysis-view', 'none', 'source-status'],
    queryFn: () =>
      fetchAnalysisViewSourceStatus(analysisStudioDataClient, selectedViewId!),
    enabled: Boolean(selectedViewId),
    staleTime: 5_000,
  })

  const citationsQuery = useQuery({
    queryKey: selectedViewId
      ? analysisStudioQueryKeys.citations(selectedViewId)
      : ['analysis-view', 'none', 'citations'],
    queryFn: () =>
      fetchAnalysisViewCitations(analysisStudioDataClient, selectedViewId!),
    enabled: Boolean(selectedViewId),
    staleTime: 5_000,
  })

  const resolveMutation = useMutation({
    mutationFn: (resolution: AnalysisSourceResolution) =>
      resolveAnalysisViewSources(analysisStudioDataClient, {
        // SAFETY: the source panel that arms this mutation is only drawn while a view is selected.
        viewId: selectedViewId as string,
        expectedVersion: sourceStatusQuery.data?.version ?? 0,
        resolution,
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({
        queryKey: analysisStudioQueryKeys.views,
      })

      if (selectedViewId) {
        void queryClient.invalidateQueries({
          queryKey: analysisStudioQueryKeys.sourceStatus(selectedViewId),
        })
        void queryClient.invalidateQueries({
          queryKey: analysisStudioQueryKeys.citations(selectedViewId),
        })
      }

      toast(
        result.resolution === 'keep'
          ? t('data.analysisStudio.keepingPinnedVersions')
          : t('data.analysisStudio.updatedCurrentVersionsV', {
              version: result.version,
            }),
        {
          description:
            result.resolution === 'keep'
              ? t('data.analysisStudio.decisionRecordedAgainstAnalysis')
              : t('data.analysisStudio.viewRePinnedLive'),
        },
      )
    },
    onError: (error) => {
      toast(t('data.analysisStudio.couldResolveStaleSource'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.analysisStudio.databaseRefused'),
      })
    },
  })

  return { sourceStatusQuery, citationsQuery, resolveMutation }
}

export function useAnalysisStudioSavedViews({
  search,
  workspaceId,
  userId,
  views,
  sources,
  spec,
  viewName,
  selectedDataset,
  selectedViewId,
  setSelectedViewId,
  setViewName,
  exportSettings,
  markClean,
  chartDirty,
  discardChart,
}: {
  search: AnalysisStudioSearch
  workspaceId: string
  userId: string
  views: readonly AnalysisViewWire[]
  sources: ReturnType<typeof toCanonicalDatasetSource>[]
  spec: ChartSpec | null
  viewName: string
  selectedDataset: CanonicalDatasetWire | null
  selectedViewId: string | null
  setSelectedViewId: (id: string | null) => void
  setViewName: (name: string) => void
  exportSettings: ExportSettings
  markClean: (
    spec: ChartSpec | null,
    name: string,
    exportSettings: ExportSettings,
  ) => void
  chartDirty: boolean
  discardChart: () => void
}) {
  const [deleteTarget, setDeleteTarget] = useState<AnalysisViewWire | null>(
    null,
  )

  const paneId = usePaneContext().paneId
  const saveRef = useRef<() => Promise<boolean>>(async () => false)
  usePendingEdit({
    dirty: chartDirty,
    label: t('data.analysisStudio.analysisStudio'),
    paneId,
    save: () => saveRef.current(),
    discard: discardChart,
  })

  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/analysis/new' })

  const saveMutation = useMutation({
    mutationFn: async (options?: { asNew?: boolean; name?: string }) => {
      const name = (options?.name ?? viewName).trim()

      if (!spec || !name) return
      const sourceRevisions = captureSourceRevisions(sources, spec)

      return saveAnalysisView(
        analysisStudioDataClient,
        {
          id: options?.asNew ? undefined : (selectedViewId ?? undefined),
          name,
          charts: chartsToSave(
            views,
            options?.asNew ? null : selectedViewId,
            spec,
          ),
          source_revisions: sourceRevisions,
          export_settings: exportSettings,
        },
        workspaceId,
        userId,
      )
    },
    onSuccess: (view) => {
      if (view) {
        setSelectedViewId(view.id)
        setViewName(view.name)
      }

      if (view) {
        markClean(
          view.charts[0],
          view.name,
          view.export_settings ?? exportSettings,
        )
        void navigate({
          search: (current) => ({ ...current, view: view.id }),
          replace: true,
          ignoreBlocker: true,
        })
      }

      if (view) {
        toast(t('data.analysisStudio.analysisViewSaved'), {
          description: `${view.name} v${view.version}`,
          action: search.returnTo
            ? {
                label: returnLabel(search.returnTo),
                onClick: () => void navigate({ to: search.returnTo }),
              }
            : undefined,
        })
      }

      void queryClient.invalidateQueries({
        queryKey: analysisStudioQueryKeys.views,
      })
    },
    onError: (error) => {
      if (
        error instanceof DataClientError &&
        error.code === 'analysis_view_missing'
      ) {
        setSelectedViewId(null)
      }

      toast(t('data.analysisStudio.couldSaveAnalysisView'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.analysisStudio.databaseRefused'),
      })
    },
  })

  async function saveChart(): Promise<boolean> {
    if (!spec) return false

    const generated = t('data.analysisStudio.defaultViewName', {
      name: selectedDataset?.name ?? t('data.analysisStudio.analysisStudio'),
    })
      .replace(/[^\p{L}\p{N} _.-]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100)
      .replace(/[ _.-]+$/, '')

    const taken = new Set(views.map((view) => view.name))
    let generatedName = generated

    for (let n = 2; taken.has(generatedName); n += 1) {
      generatedName = `${generated} ${n}`
    }

    const name = viewName.trim() || generatedName

    try {
      return Boolean(await saveMutation.mutateAsync({ name }))
    } catch {
      return false
    }
  }

  useEffect(() => {
    saveRef.current = saveChart
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      deleteAnalysisView(analysisStudioDataClient, id),
    onSuccess: (_deleted, id) => {
      toast(t('data.analysisStudio.analysisViewDeleted'))

      if (selectedViewId === id) {
        setSelectedViewId(null)
        setViewName('')
      }

      void queryClient.invalidateQueries({
        queryKey: analysisStudioQueryKeys.views,
      })
    },
    onError: (error) => {
      toast(t('data.analysisStudio.couldDeleteAnalysisView'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.analysisStudio.databaseRefused'),
      })
    },
  })

  return {
    deleteTarget,
    setDeleteTarget,
    saveMutation,
    saveChart,
    deleteMutation,
  }
}
