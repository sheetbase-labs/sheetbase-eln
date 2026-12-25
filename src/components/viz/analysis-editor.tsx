import { PickerSelect } from '#/components/record-picker/entity-picker'
import { datasetOption } from '#/components/record-picker/entity-options'
import { Icon } from '#/components/icons'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Input, Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { t } from '#/copy'
import { SaveAndAddButton } from './save-and-add-button'
import { ANALYSIS_KINDS } from '#/lib/analysis-definition'
import { AnalysisDefinitionControls } from './analysis-controls'
import type { AnalysisPanelModel } from './analysis-session'

const KIND_LABELS = {
  descriptive: t('data.analysisPanel.descriptiveAnova'),
  curve: t('data.analysisPanel.doseResponseCurve'),
  comparison: t('data.analysisPanel.comparisonKind'),
  survival: t('data.analysisPanel.survivalKind'),
  regression: t('data.analysisPanel.regressionFit'),
}

function AnalysisKindField({ model }: { model: AnalysisPanelModel }) {
  const { draft, selectedDataset, startDraft } = model

  return (
    <Field label={t('data.analysisPanel.analysis')} className="min-w-44 flex-1">
      <Select
        size="sm"
        aria-label={t('data.analysisPanel.analysis')}
        value={draft.definition?.kind ?? ''}
        disabled={!selectedDataset}
        onChange={(event) => {
          const next = ANALYSIS_KINDS.find(
            (kind) => kind === event.target.value,
          )

          if (next) startDraft(next)
        }}
      >
        {draft.definition ? null : (
          <option value="" disabled>
            {t('data.analysisPanel.chooseAnalysis')}
          </option>
        )}
        {ANALYSIS_KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {KIND_LABELS[kind]}
          </option>
        ))}
      </Select>
    </Field>
  )
}

export function AnalysisEditor({
  model,
  pageActions = false,
}: {
  model: AnalysisPanelModel
  /** The page's header has Re-run, Save and Cite, so the form leaves them out. */
  pageActions?: boolean
}) {
  const {
    datasets,
    selectedDatasetId,
    selectDataset,
    onDatasetChange,
    draft,
    selectedDataset,
    updateDefinition,
    setDraft,
    experiment,
    staleDetail,
  } = model

  return (
    <div className="space-y-3 pb-1">
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label={t('data.analysisPanel.dataset')}
          className="min-w-44 flex-1"
        >
          <PickerSelect
            noun="dataset"
            id="analysis-definition-dataset"
            aria-label={t('data.analysisPanel.ariaAnalysisDataset')}
            size="sm"
            value={selectedDatasetId}
            onChange={selectDataset}
            placeholder={t('data.analysisPanel.selectDataset')}
            clearLabel={
              onDatasetChange
                ? undefined
                : t('data.analysisPanel.selectDataset')
            }
            options={datasets.map((dataset) =>
              datasetOption({ id: dataset.datasetId, name: dataset.name }),
            )}
            className="bg-surface"
          />
        </Field>
        <AnalysisKindField model={model} />
      </div>
      {draft.definition && selectedDataset ? (
        <AnalysisDefinitionControls
          definition={draft.definition}
          table={selectedDataset}
          onChange={updateDefinition}
        />
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label={t('data.analysisPanel.nameLabel')}
          className="min-w-52 flex-1"
        >
          <Input
            aria-label={t('data.analysisPanel.ariaAnalysisName')}
            placeholder={t('data.analysisPanel.placeholderNameAnalysis')}
            value={draft.name}
            onChange={(event) =>
              setDraft((prev) => ({ ...prev, name: event.target.value }))
            }
            className="w-full bg-surface"
          />
        </Field>
        {pageActions ? null : <AnalysisEditorActions model={model} />}
        {staleDetail && !pageActions ? (
          <Badge variant="chg">
            <Icon name="warn" className="size-3" aria-hidden />
            {t('data.analysisPanel.staleSource')}
          </Badge>
        ) : null}
      </div>
      {staleDetail && !pageActions ? (
        <p role="status" className="text-caption text-fg-muted">
          {staleDetail}
        </p>
      ) : null}
      {experiment ? (
        <p className="m-0 text-caption text-fg-muted">
          {t('features.resultsAnalysis.studio.hint', {
            identifier: experiment.identifier,
            title: experiment.title,
          })}
        </p>
      ) : null}
    </div>
  )
}

function AnalysisEditorActions({ model }: { model: AnalysisPanelModel }) {
  const {
    draft,
    runnable,
    rowsQuery,
    validation,
    saveMutation,
    saveAndAddMutation,
    experiment,
    setCiteOpen,
  } = model

  return (
    <>
      <Button
        type="button"
        size="sm"
        disabled={!runnable}
        onClick={() => rowsQuery.refetch()}
      >
        <Icon name="play" /> {t('data.analysisPanel.run')}
      </Button>
      {experiment ? (
        <SaveAndAddButton
          identifier={experiment.identifier}
          ready={
            Boolean(draft.definition) &&
            validation.length === 0 &&
            draft.name.trim() !== ''
          }
          pending={saveAndAddMutation.isPending}
          onClick={() => saveAndAddMutation.mutate()}
        />
      ) : null}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={
          !draft.definition ||
          validation.length > 0 ||
          draft.name.trim() === '' ||
          saveMutation.isPending
        }
        onClick={() => saveMutation.mutate()}
      >
        <Icon name="save" className="size-3.5" aria-hidden />{' '}
        {draft.editingId
          ? t('data.analysisPanel.update')
          : t('common.actions.save')}
      </Button>
      {draft.editingId ? (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => setCiteOpen(true)}
        >
          {t('data.analysisPanel.citeNotebook')}
        </Button>
      ) : null}
    </>
  )
}
