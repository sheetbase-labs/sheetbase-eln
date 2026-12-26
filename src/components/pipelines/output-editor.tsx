import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { t } from '#/copy'
import { z } from 'zod'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import {
  checkOutputFit,
  columnForField,
  setFieldColumn,
} from '#/lib/pipelines/authoring'
import {
  fetchSchemaVersionFields,
  usePipelineOutputTargets,
  useSchemaVersionFields,
} from '#/components/pipelines/pipelines-data'
import type { PipelineOutputTargets } from '#/components/pipelines/pipelines-data'
import { createStructureFromFile } from '#/lib/import/data'
import { notebookDataClient } from '#/lib/notebook-data'
import type { PipelineOutput } from '#/lib/pipelines/config'
import { resultFields } from '#/lib/pipelines/result-fields'
import type { ResultPreview } from '#/lib/pipelines/result-preview'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

export type OutputMode = 'create' | 'append' | 'none'

export interface OutputDraft {
  mode: OutputMode
  datasetName: string
  schemaVersionId: string
  datasetId: string
  datasetLabel: string
  fieldMapping: Record<string, string> | null
}

export interface ResultSource {
  workspaceId: string
  /** The rows the pipeline gives as it stands. */
  result: ResultPreview | undefined
  /** Datasets it reads, whose columns keep their types. */
  datasetIds: readonly string[]
}

/** Whether the result has columns the kept dataset can't take. */
export function useOutputMisfit(
  output: PipelineOutput,
  resultColumns: readonly string[] | undefined,
): boolean {
  const targets = usePipelineOutputTargets()

  const schemaVersionId =
    output.mode === 'create'
      ? output.schemaVersionId
      : output.mode === 'append'
        ? targets.data?.datasets.find((d) => d.id === output.datasetId)
            ?.schemaVersionId
        : undefined

  const fields = useSchemaVersionFields(schemaVersionId ?? '')

  if (!fields.data || !resultColumns?.length) return false

  const fit = checkOutputFit(fields.data, output.fieldMapping, resultColumns)

  return fit.missing.length > 0 || fit.unmatched.length > 0
}

/** Makes the structure a new dataset needs from the columns of the result. */
function useColumnsFromResult(
  source: ResultSource | undefined,
  datasets: PipelineOutputTargets['datasets'],
) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (name: string) => {
      if (!source?.result) throw new Error(t('data.outputEditor.noResultYet'))

      const inputIds = new Set(source.datasetIds)
      const read = datasets.filter((d) => inputIds.has(d.id))

      const fields = await Promise.all(
        read.map((d) =>
          fetchSchemaVersionFields(notebookDataClient, d.schemaVersionId),
        ),
      )

      return createStructureFromFile(notebookDataClient, {
        workspaceId: source.workspaceId,
        name: name.trim() || t('data.outputEditor.newDatasetName'),
        fields: resultFields(source.result, fields.flat()).map((field) => ({
          fieldId: crypto.randomUUID(),
          key: field.key,
          label: field.label,
          logicalType: field.type,
          unit: null,
        })),
      })
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['ui-port', 'pipelines', 'output-targets'],
      }),
  })
}

const MODE_HELP: Record<OutputMode, string> = {
  none: t('data.outputEditor.resultShownRunPage'),
  create: t('data.outputEditor.datasetCreatedFirstTime'),
  append: t('data.outputEditor.everyRunAddsResult'),
}

export function OutputEditor({
  value,
  onChange,
  resultColumns,
  source,
  fieldErrors,
}: {
  value: OutputDraft
  onChange: (patch: Partial<OutputDraft>) => void

  resultColumns: string[]

  /** What a new dataset's columns can be made from. */
  source?: ResultSource

  fieldErrors: Record<string, string>
}) {
  const targets = usePipelineOutputTargets()

  const dataset = (targets.data?.datasets ?? []).find(
    (d) => d.id === value.datasetId,
  )

  const fieldsSchemaVersion =
    value.mode === 'create'
      ? value.schemaVersionId
      : value.mode === 'append'
        ? (dataset?.schemaVersionId ?? '')
        : ''

  return (
    <div className="flex flex-col gap-4">
      <Field
        label={t('data.outputEditor.whatShouldRunKeep')}
        hint={MODE_HELP[value.mode]}
      >
        <Select
          aria-label={t('data.outputEditor.ariaOutputMode')}
          value={value.mode}
          onChange={(event) =>
            onChange({
              mode: z
                .enum(['create', 'append', 'none'])
                .parse(event.target.value),
            })
          }
        >
          <option value="none">
            {t('data.outputEditor.justShowResultSave')}
          </option>
          <option value="create">
            {t('data.outputEditor.saveNewDataset')}
          </option>
          <option value="append">
            {t('data.outputEditor.addExistingDataset')}
          </option>
        </Select>
      </Field>

      {value.mode === 'create' ? (
        <CreateOutputFields
          value={value}
          onChange={onChange}
          fieldErrors={fieldErrors}
          targets={targets}
          source={source}
        />
      ) : null}

      {value.mode === 'append' ? (
        <Field
          label={t('data.outputEditor.dataset')}
          error={fieldErrors.datasetId}
          hint={t('data.outputEditor.eachRunAddsDataset')}
        >
          <SearchableSelect
            noun="dataset"
            aria-label={t('data.outputEditor.dataset')}
            value={value.datasetId}
            onValueChange={(next) =>
              onChange({ datasetId: next, fieldMapping: null })
            }
          >
            <option value="">{t('data.outputEditor.chooseDataset')}</option>
            {(targets.data?.datasets ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.displayId ? `${d.displayId} · ${d.name}` : d.name}
              </option>
            ))}
          </SearchableSelect>
        </Field>
      ) : null}

      {value.mode !== 'none' ? (
        <Field
          label={t('data.outputEditor.datasetVersionLabel')}
          error={fieldErrors.datasetLabel}
          hint={t('data.outputEditor.namesEachVersionRun')}
        >
          <Input
            aria-label={t('data.outputEditor.datasetVersionLabel')}
            value={value.datasetLabel}
            onChange={(e) => onChange({ datasetLabel: e.target.value })}
          />
        </Field>
      ) : null}

      {value.mode !== 'none' && fieldsSchemaVersion ? (
        <OutputMapping
          schemaVersionId={fieldsSchemaVersion}
          fieldMapping={value.fieldMapping}
          resultColumns={resultColumns}
          onChange={onChange}
        />
      ) : null}

      {value.mode !== 'none' && targets.isError ? (
        <Notice tone="bad" title={t('data.outputEditor.couldnTLoadDatasets')}>
          {t('data.outputEditor.choicesAboveComeFrom')}{' '}
          <Button size="sm" onClick={() => void targets.refetch()}>
            {t('common.actions.tryAgain')}
          </Button>
        </Notice>
      ) : null}
    </div>
  )
}

function CreateOutputFields({
  value,
  onChange,
  fieldErrors,
  targets,
  source,
}: {
  value: OutputDraft
  onChange: (patch: Partial<OutputDraft>) => void
  fieldErrors: Record<string, string>
  targets: Pick<
    ReturnType<typeof usePipelineOutputTargets>,
    'data' | 'isLoading' | 'isError'
  >
  source: ResultSource | undefined
}) {
  const made = useColumnsFromResult(source, targets.data?.datasets ?? [])

  return (
    <>
      <Field
        label={t('data.outputEditor.datasetName')}
        error={fieldErrors.datasetName}
        hint={t('data.outputEditor.shownDatasetsListChanging')}
      >
        <Input
          aria-label={t('data.outputEditor.datasetName')}
          value={value.datasetName}
          onChange={(e) => onChange({ datasetName: e.target.value })}
        />
      </Field>
      <Field
        label={t('data.outputEditor.datasetSchemaVersion')}
        error={fieldErrors.schemaVersionId}
        hint={t('data.outputEditor.columnsDatasetHasResult')}
      >
        <SearchableSelect
          noun="schema"
          aria-label={t('data.outputEditor.datasetSchemaVersion')}
          value={value.schemaVersionId}
          onValueChange={(next) =>
            onChange({ schemaVersionId: next, fieldMapping: null })
          }
        >
          <option value="">{t('data.outputEditor.chooseSchemaVersion')}</option>
          {(targets.data?.schemaVersions ?? []).map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </SearchableSelect>
      </Field>
      {source?.result?.columns.length && !value.schemaVersionId ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            icon="table"
            disabled={made.isPending}
            onClick={() =>
              made.mutate(value.datasetName, {
                onSuccess: ({ schemaVersionId }) =>
                  onChange({ schemaVersionId, fieldMapping: null }),
              })
            }
          >
            {t('data.outputEditor.useResultColumns', {
              count: source.result.columns.length,
            })}
          </Button>
          {made.isError ? (
            <span role="alert" className="text-label text-danger-text">
              {made.error.message}
            </span>
          ) : null}
        </div>
      ) : null}
      {!targets.isLoading &&
      !targets.isError &&
      (targets.data?.schemaVersions.length ?? 0) === 0 ? (
        <Notice tone="warn">
          {t('data.outputEditor.workspaceHasActiveDataset')}
        </Notice>
      ) : null}
    </>
  )
}

function OutputMapping({
  schemaVersionId,
  fieldMapping,
  resultColumns,
  onChange,
}: {
  schemaVersionId: string
  fieldMapping: OutputDraft['fieldMapping']
  resultColumns: string[]
  onChange: (patch: Partial<OutputDraft>) => void
}) {
  const fields = useSchemaVersionFields(schemaVersionId)
  const fieldList = fields.data ?? []
  const fit = checkOutputFit(fieldList, fieldMapping, resultColumns)

  const fits =
    resultColumns.length > 0 && !fit.missing.length && !fit.unmatched.length

  const [open, setOpen] = useState<boolean | null>(null)

  const change = (next: OutputDraft['fieldMapping']) => {
    setOpen(true)
    onChange({ fieldMapping: next })
  }

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="sr-only">
        {t('data.outputEditor.columnsResultMustProduce')}
      </legend>
      {fields.isLoading ? (
        <p className="m-0 text-label text-fg-muted">
          {t('data.outputEditor.loadingColumns')}
        </p>
      ) : fieldList.length === 0 ? (
        <p className="m-0 text-label text-fg-muted">
          {t('data.outputEditor.schemaHasActiveFields')}
        </p>
      ) : (
        <>
          {fits ? null : (
            <OutputFitFeedback fit={fit} hasResult={resultColumns.length > 0} />
          )}
          <Collapsible open={open ?? !fits} onOpenChange={setOpen}>
            <CollapsibleTrigger className="text-fg-muted">
              {fits
                ? t('data.outputEditor.columnsLastRunFit', {
                    count: resultColumns.length,
                  })
                : t('data.outputEditor.columnsResultMustProduce')}
            </CollapsibleTrigger>
            <CollapsiblePanel className="flex flex-col gap-2 pt-2">
              <p className="m-0 text-label text-fg-muted">
                {t('data.outputEditor.nameEachResultColumn')}
              </p>
              <datalist id="pipeline-result-columns">
                {resultColumns.map((column) => (
                  <option key={column} value={column} />
                ))}
              </datalist>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {fieldList.map((field) => (
                  <li
                    key={field.key}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="w-[200px] min-w-0">
                      <span className="mono text-caption">{field.key}</span>
                      {field.required ? (
                        <span aria-hidden="true"> *</span>
                      ) : null}
                      <span className="block text-caption text-fg-muted">
                        {field.label} · {field.type}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-fg-muted">
                      ←
                    </span>
                    <Input
                      className="mono h-8 w-[200px] text-caption"
                      list="pipeline-result-columns"
                      aria-label={t('data.outputEditor.ariaResultColumn', {
                        key: field.key,
                      })}
                      placeholder={field.key}
                      value={columnForField(fieldMapping, field.key)}
                      onChange={(e) =>
                        change(
                          setFieldColumn(
                            fieldMapping,
                            field.key,
                            e.target.value,
                          ),
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
              {fieldMapping ? (
                <div>
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() => change(null)}
                  >
                    {t('data.outputEditor.clearColumnMatching')}
                  </Button>
                </div>
              ) : null}
            </CollapsiblePanel>
          </Collapsible>
        </>
      )}
    </fieldset>
  )
}

function OutputFitFeedback({
  fit,
  hasResult,
}: {
  fit: ReturnType<typeof checkOutputFit>
  hasResult: boolean
}) {
  if (!hasResult)
    return (
      <p className="m-0 text-label text-fg-muted">
        {t('data.outputEditor.runPipelineOnceResult')}
      </p>
    )

  return (
    <Notice tone="warn" title={t('data.outputEditor.lastRunSColumns')}>
      {[
        fit.missing.length
          ? t('data.outputEditor.columnFeeds', {
              fields: fit.missing.join(', '),
            })
          : null,
        fit.unmatched.length
          ? t('data.outputEditor.noField', {
              count: fit.unmatched.length,
              fields: fit.unmatched.join(', '),
            })
          : null,
      ]
        .filter(Boolean)
        .join(' ')}
    </Notice>
  )
}
