import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  useCallback,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { t } from '#/copy'
import { toast } from '#/components/ui/sonner'
import { decodeAnalysisBlockDefinition } from '#/lib/analysis-definition'
import type {
  RegressionFitRow,
  ANALYSIS_KINDS,
} from '#/lib/analysis-definition'
import { chartRowSchema } from '#/lib/chart-spec'
import {
  analysisDefinitionQueryKeys,
  captureDefinitionSourceRevisions,
  deleteAnalysisDefinition,
  detectStaleSources,
  fetchAnalysisDefinitions,
  saveAnalysisDefinition,
} from '#/lib/analysis-definitions-data'
import type { AnalysisDefinitionWire } from '#/lib/analysis-definitions-data'
import { resolveDatasetRef, sciDataClient } from '#/lib/chart-data'
import type { CanonicalDatasetSource } from '#/lib/chart-data'
import type { DataClient } from '#/lib/data-client'
import {
  addAnalysisToNotebook,
  notebookBlockHref,
} from '#/lib/analysis-notebook'
import { notebookDataClient, notebookQueryKeys } from '#/lib/notebook-data'
import { buildRegressionFitChart, buildCurveFitChart } from './analysis-charts'
import type { DefinitionPatch } from './analysis-controls'
import {
  emptyDraft,
  patchDefinitionDraft,
  startDefinitionDraft,
} from './analysis-draft'
import type { DefinitionDraft } from './analysis-draft'
import { useAnalysisExecution } from './analysis-execution'

export interface AnalysisPanelProps {
  datasets: CanonicalDatasetSource[]
  dataClient?: DataClient
  workspaceId: string
  userId: string

  initialDatasetId?: string | null

  onDatasetChange?: (datasetId: string) => void

  initialSnapshotId?: string | null

  initialDefinitionId?: string

  experimentId?: string

  standalone?: boolean
}

const noDefinitions: AnalysisDefinitionWire[] = []

function describeSaveError(error: Error): string {
  const { message } = error

  if (message.includes('uq_analysis_definitions_workspace_owner_name'))
    return t('features.resultsAnalysis.studio.nameTaken')

  return message || t('data.analysisPanel.databaseRefused')
}

export function useAnalysisSession({
  datasets,
  dataClient = sciDataClient,
  workspaceId,
  userId,
  initialDatasetId,
  onDatasetChange,
  initialSnapshotId,
  initialDefinitionId,
  experimentId,
}: AnalysisPanelProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [selectedDatasetId, setSelectedDatasetId] = useState(
    initialDatasetId && datasets.some((d) => d.datasetId === initialDatasetId)
      ? initialDatasetId
      : '',
  )

  const [snapshotId, setSnapshotId] = useState<string | null>(
    initialSnapshotId ?? null,
  )

  const [citeOpen, setCiteOpen] = useState(false)
  const [draft, setDraft] = useState<DefinitionDraft>(emptyDraft)

  const [adoptedInitialDataset, setAdoptedInitialDataset] =
    useState(selectedDatasetId)

  if (
    initialDatasetId &&
    adoptedInitialDataset !== initialDatasetId &&
    datasets.some((dataset) => dataset.datasetId === initialDatasetId)
  ) {
    setAdoptedInitialDataset(initialDatasetId)

    if (selectedDatasetId !== initialDatasetId) {
      setSelectedDatasetId(initialDatasetId)
      setSnapshotId(initialSnapshotId ?? null)
      setDraft(emptyDraft)
    }
  }

  const definitionsQuery = useQuery({
    queryKey: analysisDefinitionQueryKeys.all,
    queryFn: () => fetchAnalysisDefinitions(dataClient),
    staleTime: 10_000,
  })

  const definitions = definitionsQuery.data ?? noDefinitions

  const rowsQuery = useQuery({
    queryKey: [
      'analysis-definition-rows',
      selectedDatasetId,
      snapshotId,
    ] as const,
    queryFn: () =>
      resolveDatasetRef(dataClient, {
        datasetId: selectedDatasetId,
        datasetVersionId: snapshotId ?? undefined,
      }),
    enabled: Boolean(selectedDatasetId),
    staleTime: 10_000,
  })

  const selectedDataset =
    rowsQuery.data?.source ??
    (snapshotId
      ? null
      : (datasets.find((d) => d.datasetId === selectedDatasetId) ?? null))

  const { validation, runnable, execution } = useAnalysisExecution({
    draft,
    selectedDatasetId,
    rowsQuery,
  })

  function updateDefinition(patch: DefinitionPatch) {
    setDraft((previous) => patchDefinitionDraft(previous, patch))
  }

  function startDraft(kind: (typeof ANALYSIS_KINDS)[number]) {
    if (!selectedDataset) return
    setDraft(
      startDefinitionDraft({ kind, source: selectedDataset, snapshotId }),
    )
  }

  const applyDefinition = useCallback((saved: AnalysisDefinitionWire) => {
    const decoded = decodeAnalysisBlockDefinition(saved.definition)

    if (!decoded.ok) {
      toast(decoded.errors.map((error) => error.message).join('\n'))

      return
    }

    if (decoded.definition.kind === 'chart') {
      toast(t('data.analysisPanel.analysisChartOnlySo'))

      return
    }

    const def = decoded.definition
    setDraft({
      editingId: saved.id,
      name: saved.name,
      definition: def,
    })
    setSelectedDatasetId(def.datasets[0]?.datasetId ?? '')
    setSnapshotId(def.datasets[0]?.datasetVersionId ?? null)

    return def.datasets[0]?.datasetId ?? ''
  }, [])

  const notifyDatasetChange = useEffectEvent((datasetId: string) =>
    onDatasetChange?.(datasetId),
  )

  const loadDefinition = useCallback(
    (saved: AnalysisDefinitionWire) => {
      const datasetId = applyDefinition(saved)

      if (datasetId !== undefined) onDatasetChange?.(datasetId)
    },
    [applyDefinition, onDatasetChange],
  )

  const openedDefinition = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (
      !initialDefinitionId ||
      openedDefinition.current === initialDefinitionId
    )
      return
    const saved = definitions.find((row) => row.id === initialDefinitionId)

    if (!saved) return
    openedDefinition.current = initialDefinitionId
    const datasetId = applyDefinition(saved)

    if (datasetId !== undefined) notifyDatasetChange(datasetId)
  }, [initialDefinitionId, definitions, applyDefinition])

  function saveDefinition() {
    if (!draft.definition || !draft.name.trim()) return Promise.resolve(null)

    return saveAnalysisDefinition(
      dataClient,
      {
        id: draft.editingId ?? undefined,
        name: draft.name.trim(),
        definition: draft.definition,
        source_revisions: captureDefinitionSourceRevisions(
          selectedDataset ? [selectedDataset] : [],
          draft.definition,
        ),
      },
      workspaceId,
      userId,
    )
  }

  const saveMutation = useMutation({
    mutationFn: saveDefinition,
    onSuccess: (saved) => {
      if (saved) loadDefinition(saved)
      void queryClient.invalidateQueries({
        queryKey: analysisDefinitionQueryKeys.all,
      })
    },
    onError: (error) =>
      toast(t('features.resultsAnalysis.studio.couldSave'), {
        description: describeSaveError(error),
      }),
  })

  const experimentQuery = useQuery({
    queryKey: ['analysis-panel', 'save-target', experimentId],
    enabled: Boolean(experimentId),
    queryFn: async () =>
      (
        await notebookDataClient.list<{
          id: string
          identifier: string
          title: string
        }>(
          'records',
          `?id=eq.${encodeURIComponent(experimentId ?? '')}&kind=eq.experiment&select=id,identifier,title&limit=1`,
        )
      ).at(0) ?? null,
    staleTime: 60_000,
  })

  const experiment = experimentQuery.data ?? null

  const saveAndAddMutation = useMutation({
    mutationFn: async () => {
      const saved = await saveDefinition()

      if (!saved || !experiment) return null

      loadDefinition(saved)

      const added = await addAnalysisToNotebook(notebookDataClient, {
        recordId: experiment.id,
        definitionId: saved.id,
        title: draft.name,
      })

      return { saved, added, experiment }
    },
    onSuccess: (done) => {
      if (!done) return
      loadDefinition(done.saved)
      void queryClient.invalidateQueries({
        queryKey: analysisDefinitionQueryKeys.all,
      })

      for (const key of [
        notebookQueryKeys.record(done.experiment.id),
        notebookQueryKeys.blocks(done.experiment.id),
        notebookQueryKeys.activity(done.experiment.id),
        ['ui-port', 'experiment', 'result-analysis-blocks', done.experiment.id],
      ])
        void queryClient.invalidateQueries({ queryKey: key })

      void navigate({
        to: notebookBlockHref(done.experiment.id, done.added.blockId),
      })
    },
    onError: (error) =>
      toast(t('features.resultsAnalysis.studio.couldAdd'), {
        description: describeSaveError(error),
      }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAnalysisDefinition(dataClient, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: analysisDefinitionQueryKeys.all,
      })
    },
    onError: (error) =>
      toast(t('data.analysisPanel.couldDeleteSavedAnalysis'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.analysisPanel.databaseRefused'),
      }),
  })

  const [deleteTarget, setDeleteTarget] =
    useState<AnalysisDefinitionWire | null>(null)

  const fitChart = useMemo(() => {
    const resolved = rowsQuery.data

    if (
      !execution ||
      !execution.ok ||
      execution.result.kind !== 'regression' ||
      !draft.definition ||
      draft.definition.kind !== 'regression' ||
      draft.definition.group ||
      !resolved ||
      resolved.truncated ||
      resolved.rows.length === 0
    )
      return null

    const fit: RegressionFitRow =
      execution.result.rows.find((row) => row.group === 'all') ??
      execution.result.rows[0]

    return buildRegressionFitChart({
      definition: draft.definition,
      fit,
      rows: resolved.rows.map((row) => chartRowSchema.parse(row)),
    })
  }, [execution, draft.definition, rowsQuery.data])

  const curveCharts = useMemo(() => {
    if (!execution || !execution.ok || execution.result.kind !== 'curve')
      return []

    return execution.result.rows
      .map((row) => ({ group: row.group, chart: buildCurveFitChart(row) }))
      .filter(
        (
          entry,
        ): entry is {
          group: string
          chart: NonNullable<ReturnType<typeof buildCurveFitChart>>
        } => entry.chart !== null,
      )
      .slice(0, 6)
  }, [execution])

  const staleDetail = useMemo(() => {
    if (!draft.editingId) return null
    const saved = definitions.find((d) => d.id === draft.editingId)

    if (!saved) return null

    return detectStaleSources(saved.source_revisions, datasets)
  }, [draft.editingId, definitions, datasets])

  function selectDataset(id: string) {
    setSelectedDatasetId(id)
    setSnapshotId(null)
    setDraft(emptyDraft)
    onDatasetChange?.(id)
  }

  return {
    datasets,
    dataClient,
    onDatasetChange,
    experimentId,
    navigate,
    selectedDatasetId,
    setSelectedDatasetId,
    snapshotId,
    setSnapshotId,
    draft,
    setDraft,
    citeOpen,
    setCiteOpen,
    definitions,
    definitionsQuery,
    rowsQuery,
    selectedDataset,
    validation,
    runnable,
    execution,
    updateDefinition,
    startDraft,
    loadDefinition,
    selectDataset,
    saveMutation,
    saveAndAddMutation,
    experiment,
    deleteMutation,
    deleteTarget,
    setDeleteTarget,
    fitChart,
    curveCharts,
    staleDetail,
  }
}

export type AnalysisPanelModel = ReturnType<typeof useAnalysisSession>
