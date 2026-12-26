import { SearchableSelect } from '#/components/record-picker/searchable-select'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { IconButton } from '#/components/ui/icon-button'
import { Input, Field } from '#/components/ui/input'
import { suggestPipelineKey } from '#/lib/pipelines/authoring'
import { INPUT_NAME_RE, MAX_INPUTS } from '#/lib/pipelines/config'
import type { PipelineInput } from '#/lib/pipelines/config'
import { useEditorRows } from './use-editor-rows'
import {
  datasetsOf,
  schemasOf,
  useDatasetVersionChoices,
} from '#/components/pipelines/pipelines-data'

/** A table name for a dataset: its first words, and never one that is taken. */
function nameFor(dataset: string, taken: readonly string[]): string {
  const words = suggestPipelineKey(dataset.split(/[,(:;]/)[0])

  const base =
    words.split('_').slice(0, 4).join('_').slice(0, 40).replace(/_+$/, '') ||
    'data'

  const used = new Set(taken)
  let name = base

  for (let n = 2; used.has(name); n += 1) name = `${base}_${n}`

  return name
}

/** On show until the first dataset is chosen, so there is nothing to add. */
const FIRST: PipelineInput[] = [{ name: '', required: true }]

export function InputsEditor({
  inputs: chosen,
  onChange,
}: {
  inputs: PipelineInput[]
  onChange: (inputs: PipelineInput[]) => void
}) {
  const inputs = chosen.length ? chosen : FIRST
  const { rows, change } = useEditorRows(inputs, onChange)

  const patch = (index: number, changes: Partial<PipelineInput>) =>
    change(
      inputs.map((item, position) =>
        position === index ? { ...item, ...changes } : item,
      ),
    )

  return (
    <div className="flex max-w-[760px] flex-col gap-2">
      {rows.map(({ id, value: input }, index) => (
        <InputRow
          key={id}
          input={input}
          index={index}
          taken={inputs.flatMap((other, position) =>
            position === index ? [] : [other.name],
          )}
          onPatch={(changes) => patch(index, changes)}
          onRemove={
            chosen.length
              ? () => {
                  const remaining = inputs.filter(
                    (_, position) => position !== index,
                  )

                  change(remaining, remaining)
                }
              : undefined
          }
        />
      ))}
      <div>
        <Button
          size="sm"
          icon="plus"
          disabled={!chosen.length || inputs.length >= MAX_INPUTS}
          onClick={() => change([...inputs, { name: '', required: true }])}
        >
          {t('data.inputsEditor.addInput')}
        </Button>
      </div>
    </div>
  )
}

function InputRow({
  input,
  index,
  taken,
  onPatch,
  onRemove,
}: {
  input: PipelineInput
  index: number
  taken: readonly string[]
  onPatch: (change: Partial<PipelineInput>) => void
  onRemove: (() => void) | undefined
}) {
  const n = index + 1
  const choices = useDatasetVersionChoices(true)
  const datasets = datasetsOf(choices.data ?? [])
  const nameInvalid = input.name !== '' && !INPUT_NAME_RE.test(input.name)

  const choose = (datasetId: string) => {
    const dataset = datasets.find((choice) => choice.datasetId === datasetId)

    onPatch({
      datasetId: datasetId || undefined,
      schemaId: dataset?.schemaId || undefined,
      // Steps already read a name that is set, so it stays.
      name:
        input.name || !dataset
          ? input.name
          : nameFor(dataset.datasetName, taken),
    })
  }

  return (
    <Card tone="plain" className="flex flex-col gap-2 border-border-subtle">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <SearchableSelect
            noun="dataset"
            size="sm"
            aria-label={t('data.inputsEditor.ariaInputDataset', { n })}
            value={input.datasetId ?? ''}
            onValueChange={choose}
          >
            <option value="">{t('data.inputsEditor.chooseDataset')}</option>
            {datasets.map((dataset) => (
              <option key={dataset.datasetId} value={dataset.datasetId}>
                {dataset.label.split(' — ')[0]}
              </option>
            ))}
          </SearchableSelect>
        </div>
        {onRemove ? (
          <IconButton
            icon="trash"
            label={t('data.inputsEditor.ariaRemoveInput', { n })}
            onClick={onRemove}
          />
        ) : null}
      </div>
      <Collapsible defaultOpen={input.name !== '' && !input.datasetId}>
        <CollapsibleTrigger className="text-fg-muted">
          {input.name
            ? t('data.inputsEditor.calledInSteps', { name: input.name })
            : t('data.inputsEditor.nameAndColumns')}
        </CollapsibleTrigger>
        <CollapsiblePanel className="grid gap-3 pt-2 sm:grid-cols-2">
          <Field
            label={t('data.inputsEditor.name')}
            error={
              nameInvalid
                ? t('data.inputsEditor.lowerCaseLettersNumbers')
                : undefined
            }
          >
            <Input
              size="sm"
              className="mono"
              aria-label={t('data.inputsEditor.ariaInputName', { n })}
              placeholder={t('data.inputsEditor.placeholderEGReadings')}
              value={input.name}
              onChange={(event) => onPatch({ name: event.target.value })}
            />
          </Field>
          <Field
            label={t('data.inputsEditor.expectedDatasetSchema')}
            hint={t('data.inputsEditor.runDialogListsDataset')}
          >
            <SearchableSelect
              noun="schema"
              size="sm"
              aria-label={t('data.inputsEditor.ariaInputExpectedSchema', { n })}
              value={input.schemaId ?? ''}
              onValueChange={(value) =>
                onPatch({ schemaId: value || undefined })
              }
            >
              <option value="">{t('data.inputsEditor.anySchema')}</option>
              {schemasOf(choices.data ?? []).map((schema) => (
                <option key={schema.id} value={schema.id}>
                  {schema.name}
                </option>
              ))}
            </SearchableSelect>
          </Field>
          <Field label={t('data.inputsEditor.note')} className="sm:col-span-2">
            <Input
              size="sm"
              aria-label={t('data.inputsEditor.ariaInputDescription', { n })}
              placeholder={t('data.inputsEditor.placeholderWhatDataGoesHere')}
              value={input.description ?? ''}
              onChange={(event) =>
                onPatch({ description: event.target.value || undefined })
              }
            />
          </Field>
        </CollapsiblePanel>
      </Collapsible>
    </Card>
  )
}
