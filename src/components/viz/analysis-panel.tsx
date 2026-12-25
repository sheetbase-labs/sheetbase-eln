import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ObjectLink } from '#/components/ui/object-link'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import { ChartRenderer } from '#/components/viz/chart-renderer'
import { ExtensionAnalysisSection } from '#/components/viz/extension-analysis'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Input, Field } from '#/components/ui/input'
import { RecordPicker } from '#/components/record-picker/record-picker'
import type { PickerItem } from '#/components/record-picker/record-picker-data'
import { toast } from '#/components/ui/sonner'
import { freezeAnalysisBlock } from '#/lib/analysis-definitions-data'
import type { AnalysisDefinitionWire } from '#/lib/analysis-definitions-data'
import type { DataClient } from '#/lib/data-client'
import { AnalysisExecutionResult } from './analysis-results'
import { useAnalysisSession } from './analysis-session'
import type { AnalysisPanelProps } from './analysis-session'
import { AnalysisEditor } from './analysis-editor'
import { SnapshotSourceBanner } from './snapshot-source-banner'
import {
  fetchRecord,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { insertBlock } from '#/lib/notebook-mutations'
import { Card } from '#/components/ui/card'

export { AnalysisResultTable } from './analysis-results'

export type { AnalysisPanelProps } from './analysis-session'

export function AnalysisPanel(props: AnalysisPanelProps) {
  const model = useAnalysisSession(props)

  return (
    <AnalysisPanelView model={model} standalone={props.standalone} part="all" />
  )
}

export type AnalysisSession = ReturnType<typeof useAnalysisSession>

export { useAnalysisSession }

function FittedCurve({ model }: { model: AnalysisSession }) {
  const { draft, execution, fitChart } = model

  if (fitChart)
    return (
      <div className="border-t pt-3">
        <p className="mb-2 text-label font-medium text-fg">
          {t('data.analysisPanel.fittedCurveOverObservations')}
        </p>
        <ChartRenderer
          title={t('data.analysisPanel.fitPreview')}
          hideTitle
          spec={fitChart.spec}
          materialised={fitChart.materialised}
          frozen={null}
          showTableAlternative={false}
          plotHeight={220}
          className="rounded-none border-0 bg-transparent shadow-none"
        />
      </div>
    )

  const grouped =
    draft.definition?.kind === 'regression' && draft.definition.group

  return execution?.ok && grouped ? (
    <Card
      render={<p />}
      className="border-dashed bg-surface-muted/20 text-caption text-fg-muted"
    >
      {t('data.analysisPanel.groupedFitsProduceOne')}
    </Card>
  ) : null
}

/**
 * The panel in one piece, or split: `setup` is the form that says what to
 * run, `results` is everything it produces. A page can put the setup in its
 * side panel and the results in the body from one shared session.
 */
export function AnalysisPanelView({
  model,
  standalone,
  part,
  pageActions = false,
}: {
  model: AnalysisSession
  standalone?: boolean
  part: 'all' | 'setup' | 'results'
  /** The page's header has Re-run, Save and Cite, so the form leaves them out. */
  pageActions?: boolean
}) {
  const {
    dataClient,
    experimentId,
    navigate,
    selectedDatasetId,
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
    execution,
    loadDefinition,
    deleteMutation,
    deleteTarget,
    setDeleteTarget,
    curveCharts,
  } = model

  if (part === 'setup')
    return <AnalysisEditor model={model} pageActions={pageActions} />

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {snapshotId && selectedDatasetId ? (
        <SnapshotSourceBanner
          client={dataClient}
          datasetId={selectedDatasetId}
          datasetVersionId={snapshotId}
          onUseLive={() => {
            setSnapshotId(null)
            setDraft((prev) =>
              prev.definition
                ? {
                    ...prev,
                    definition: {
                      ...prev.definition,
                      datasets: prev.definition.datasets.map(
                        ({ datasetId }) => ({ datasetId }),
                      ),
                    },
                  }
                : prev,
            )
          }}
        />
      ) : null}
      {part === 'all' ? <AnalysisEditor model={model} /> : null}

      <ExtensionAnalysisSection
        dataset={selectedDataset}
        rows={rowsQuery.data?.rows}
        flags={rowsQuery.data?.flags}
        truncated={rowsQuery.data?.truncated ?? false}
      />

      {curveCharts.map(({ group, chart }, index) => (
        <div
          key={group}
          className={part === 'all' || index > 0 ? 'border-t pt-3' : undefined}
        >
          <p className="mb-2 text-label font-medium text-fg">
            {group === 'all'
              ? t('data.analysisPanel.curveOverStandards')
              : t('data.analysisPanel.curveOverStandardsGroup', { group })}
          </p>
          <ChartRenderer
            title={t('data.analysisPanel.fitPreview')}
            hideTitle
            spec={chart.spec}
            materialised={chart.materialised}
            frozen={null}
            showTableAlternative={false}
            plotHeight={240}
            className="rounded-none border-0 bg-transparent shadow-none"
          />
        </div>
      ))}

      <AnalysisExecutionResult error={rowsQuery.error} execution={execution} />

      <FittedCurve model={model} />

      {citeOpen && draft.editingId ? (
        <CiteDefinitionDialog
          client={dataClient}
          definitionId={draft.editingId}
          defaultTitle={draft.name}
          defaultExperimentId={experimentId}
          onClose={() => setCiteOpen(false)}
          onCited={(experiment) => {
            setCiteOpen(false)
            toast(t('data.analysisPanel.citedNotebook'), {
              description: t('data.analysisPanel.nowShowsAnalysis', {
                identifier: experiment.identifier,
              }),
              action: {
                label: t('data.analysisPanel.openNotebook'),
                onClick: () =>
                  void navigate({
                    to: '/experiments/$expId/notebook',
                    params: { expId: experiment.id },
                  }),
              },
            })
          }}
        />
      ) : null}

      {standalone ? null : (
        <SavedDefinitionsList
          definitions={definitions}
          loading={definitionsQuery.isLoading}
          activeId={draft.editingId}
          onLoad={loadDefinition}
          onDelete={setDeleteTarget}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('data.analysisPanel.deleteSavedAnalysis')}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {t('data.analysisPanel.sourceRevisionsRecordedDeleted', {
                name: deleteTarget?.name ?? '',
              })}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel disabled={deleteMutation.isPending}>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (!deleteTarget) return
                deleteMutation.mutate(deleteTarget.id)
                setDeleteTarget(null)
              }}
            >
              {deleteMutation.isPending
                ? t('data.analysisPanel.deleting')
                : t('common.actions.delete')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </div>
  )
}

function SavedDefinitionsList({
  definitions,
  loading,
  activeId,
  onLoad,
  onDelete,
}: {
  definitions: AnalysisDefinitionWire[]
  loading: boolean
  activeId: string | null
  onLoad: (saved: AnalysisDefinitionWire) => void
  onDelete: (saved: AnalysisDefinitionWire) => void
}) {
  if (loading)
    return (
      <div className="p-3 text-caption text-fg-muted" role="status">
        {t('data.analysisPanel.loadingSavedAnalyses')}
      </div>
    )

  if (definitions.length === 0)
    return (
      <div className="p-3 text-caption text-fg-muted" role="status">
        {t('data.analysisPanel.savedAnalysesYet')}
      </div>
    )

  return (
    <ul
      className="space-y-1 overflow-auto"
      aria-label={t('data.analysisPanel.ariaSavedAnalyses')}
    >
      {definitions.map((saved) => (
        <Card
          render={<li />}
          padding="sm"
          tone="plain"
          key={saved.id}
          className="flex items-center justify-between gap-2 text-caption"
        >
          <ObjectLink kind="analysis" id={saved.id}>
            {saved.name}
          </ObjectLink>
          <span className="flex items-center gap-2">
            <Badge variant="kind">v{saved.version}</Badge>
            {activeId === saved.id ? (
              <Badge>{t('data.analysisPanel.savingEditsHere')}</Badge>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onLoad(saved)}
            >
              {t('data.analysisPanel.load')}
            </Button>
            <Button
              type="button"
              size="icon"
              variant="quiet"
              aria-label={t('data.analysisPanel.ariaDelete', {
                name: saved.name,
              })}
              onClick={() => onDelete(saved)}
            >
              <Icon name="trash" className="size-3.5" aria-hidden />
            </Button>
          </span>
        </Card>
      ))}
    </ul>
  )
}

function CiteDefinitionDialog({
  client = notebookDataClient,
  definitionId,
  defaultTitle,
  defaultExperimentId,
  onClose,
  onCited,
}: {
  client?: DataClient
  definitionId: string
  defaultTitle: string
  defaultExperimentId?: string
  onClose: () => void
  onCited: (experiment: { id: string; identifier: string }) => void
}) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState(defaultTitle)
  const [picked, setPicked] = useState<PickerItem | null>(null)

  const handed = useQuery({
    queryKey: ['analysis-panel', 'cite-target', defaultExperimentId],
    enabled: Boolean(defaultExperimentId),
    queryFn: async () =>
      (
        await client.list<{ id: string; identifier: string }>(
          'records',
          `?id=eq.${encodeURIComponent(defaultExperimentId ?? '')}&kind=eq.experiment&select=id,identifier&limit=1`,
        )
      ).at(0) ?? null,
  })

  const target = picked
    ? { id: picked.id, identifier: picked.identifier }
    : (handed.data ?? null)

  const cite = useMutation({
    mutationFn: async (experiment: { id: string; identifier: string }) => {
      const record = await fetchRecord(client, experiment.id)

      const inserted = await insertBlock(client, {
        recordId: experiment.id,
        type: 'analysis',
        payload: { title: title.trim(), definitionId },
        expectedStructureVersion: record?.structureVersion,
      })

      await freezeAnalysisBlock(client, {
        blockId: inserted.block.id,
        expectedVersion: inserted.block.version,
      })

      return experiment
    },
    onSuccess: (experiment) => onCited(experiment),
    onSettled: (_result, _error, experiment) => {
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.record(experiment.id),
      })
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.blocks(experiment.id),
      })
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.activity(experiment.id),
      })
    },
    onError: (error) =>
      toast.error(t('data.analysisPanel.couldCite'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.analysisPanel.databaseRefused'),
      }),
  })

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('data.analysisPanel.citeNotebook2')}
          description={t('data.analysisPanel.addsAnalysisExperimentS')}
        />
        <DialogBody>
          <Field label={t('data.analysisPanel.title')}>
            <Input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <div className="min-h-[220px] rounded-md border border-border">
            <RecordPicker
              allowed={['Experiment']}
              exclude={[]}
              onPick={(items) => setPicked(items[0] ?? null)}
            />
          </div>
          {target ? (
            <span className="text-label text-fg-muted">
              {t('data.analysisPanel.citingInto', {
                identifier: target.identifier,
              })}
            </span>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={cite.isPending || !title.trim() || !target}
            onClick={() => {
              if (target) cite.mutate(target)
            }}
          >
            {cite.isPending
              ? t('data.analysisPanel.citing')
              : t('data.analysisPanel.cite')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
