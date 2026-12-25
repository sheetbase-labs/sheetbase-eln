import { PickerSelect } from '#/components/record-picker/entity-picker'
import { datasetOption } from '#/components/record-picker/entity-options'
import { Icon } from '#/components/icons'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Input, Field } from '#/components/ui/input'
import { t } from '#/copy'
import { cn } from '#/lib/utils'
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

export function AnalysisEditor({ model }: { model: AnalysisPanelModel }) {
  const {
    datasets,
    selectedDatasetId,
    selectDataset,
    onDatasetChange,
    draft,
    selectedDataset,
    startDraft,
    updateDefinition,
    runnable,
    rowsQuery,
    setDraft,
    validation,
    saveMutation,
    saveAndAddMutation,
    experiment,
    setCiteOpen,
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
        <fieldset className="m-0 min-w-40 flex-none border-0 p-0">
          <legend className="mb-1 p-0 text-label text-fg-muted">
            {t('data.analysisPanel.analysis')}
          </legend>
          <div className="flex flex-wrap items-center gap-1">
            {ANALYSIS_KINDS.map((kind) => (
              <Button
                key={kind}
                type="button"
                size="sm"
                variant="secondary"
                className={cn(
                  draft.definition?.kind === kind &&
                    'border-border-strong bg-nav-selected font-medium hover:bg-nav-selected',
                )}
                disabled={!selectedDataset}
                aria-pressed={draft.definition?.kind === kind}
                onClick={() => startDraft(kind)}
              >
                <Icon name="sigma" className="size-3.5" aria-hidden />
                {KIND_LABELS[kind]}
              </Button>
            ))}
          </div>
        </fieldset>
      </div>
      {draft.definition && selectedDataset ? (
        <AnalysisDefinitionControls
          definition={draft.definition}
          table={selectedDataset}
          onChange={updateDefinition}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!runnable}
          onClick={() => rowsQuery.refetch()}
        >
          <Icon name="play" /> {t('data.analysisPanel.run')}
        </Button>
        <Field
          label={t('data.analysisPanel.nameLabel')}
          className="flex-row items-center gap-2"
        >
          <Input
            aria-label={t('data.analysisPanel.ariaAnalysisName')}
            placeholder={t('data.analysisPanel.placeholderNameAnalysis')}
            value={draft.name}
            onChange={(event) =>
              setDraft((prev) => ({ ...prev, name: event.target.value }))
            }
            className="h-[26px] w-48 bg-surface text-label max-md:h-8"
          />
        </Field>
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
        {staleDetail ? (
          <Badge variant="chg">
            <Icon name="warn" className="size-3" aria-hidden />
            {t('data.analysisPanel.staleSource')}
          </Badge>
        ) : null}
      </div>
      {staleDetail ? (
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
