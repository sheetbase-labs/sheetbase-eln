import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { t } from '#/copy'
import { InputsEditor } from '#/components/pipelines/inputs-editor'
import { OutputEditor } from '#/components/pipelines/output-editor'
import {
  useDatasetVersionChoices,
  useSchedules,
} from '#/components/pipelines/pipelines-data'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { SectionHeading } from '#/components/ui/section-heading'
import type { PipelineConfig, PipelineStep } from '#/lib/pipelines/config'
import { isNoCodeKind } from '#/lib/pipelines/no-code/forms'
import {
  convertToSql,
  duplicateStep,
  moveStep,
  removeStep,
  updateStep,
} from '#/lib/pipelines/step-list'
import { scheduleSpecLabel } from '#/routes/pipelines/-schedule-labels'
import { EffectPanel } from './effect-panel'
import { isEffectStep, kindLabel } from './kinds'
import { PipelineSettings } from './pipeline-settings'
import { RowsPanel } from './rows-panel'
import { destinationName, useNotificationDestinations } from './step-bodies'
import { StepDetail } from './step-detail'
import {
  nextOutput,
  outputDraftOf,
  outputErrorsOf,
  stepFromFile,
  withFileStep,
  withNewStep,
} from './step-edits'
import { StepMenu } from './step-menu'
import { StepRail } from './step-rail'
import { TryResult } from './try-result'
import { useLiveSteps } from './use-live-steps'
import type { LiveSteps } from './use-live-steps'
import { usePipelineEditor } from './use-pipeline-editor'
import type { PipelineEditor, Selection } from './use-pipeline-editor'

function startsTextOf(
  schedules: ReturnType<typeof useSchedules>['data'],
  datasetNames: Map<string, string>,
): string {
  if (!schedules?.length) return t('data.stepList.startsDefault')

  return schedules
    .map((s) => scheduleSpecLabel(s.kind, s.spec, datasetNames))
    .join(t('data.stepList.startsJoin'))
}

function dataTextOf(
  config: PipelineConfig,
  datasetNames: Map<string, string>,
): string {
  if (!config.inputs.length) return t('data.stepList.inputsNone')

  return config.inputs
    .map((input) => datasetNames.get(input.datasetId ?? '') ?? input.name)
    .filter(Boolean)
    .join(', ')
}

/** The part on show: the picked one, or the first that is left to do. */
function shownPart(config: PipelineConfig, picked: Selection | null) {
  const index = config.steps.findIndex((s) => `step:${s.name}` === picked)

  if (index >= 0) return { id: picked ?? 'inputs', index }

  if (picked === 'output' || picked === 'settings')
    return { id: picked, index: -1 }

  return { id: 'inputs' as const, index: -1 }
}

export function StepList() {
  const editor = usePipelineEditor()

  return editor.config ? (
    <StepWorksheet editor={editor} config={editor.config} />
  ) : null
}

function StepWorksheet({
  editor,
  config,
}: {
  editor: PipelineEditor
  config: PipelineConfig
}) {
  const { setConfig, setSelected } = editor
  const navigate = useNavigate()
  const live = useLiveSteps(editor)
  const [dropError, setDropError] = useState<string | null>(null)
  const destinations = useNotificationDestinations()
  const schedules = useSchedules(editor.pipelineId)
  const choices = useDatasetVersionChoices(true)
  const { id, index } = shownPart(config, editor.selected)
  const step = index >= 0 ? config.steps[index] : undefined

  const datasetNames = new Map(
    (choices.data ?? []).map((c) => [c.datasetId, c.datasetName]),
  )

  const nameOfDestination = (destination: string) => {
    const found = destinations.data?.find((d) => d.id === destination)

    return found ? destinationName(found) : undefined
  }

  const takeFile = async (file: File) => {
    setDropError(null)
    const made = await stepFromFile(file, config.steps)

    if (!made) {
      setDropError(t('data.stepList.dropRefused', { name: file.name }))

      return
    }

    setConfig((c) => withFileStep(c, made))
    setSelected(`step:${made.name}`)
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 max-md:flex-col">
      <StepRail
        editor={editor}
        config={config}
        live={live}
        selected={id}
        startsText={startsTextOf(schedules.data, datasetNames)}
        dataText={dataTextOf(config, datasetNames)}
        destinationLabel={nameOfDestination}
        onSelect={setSelected}
        onStarts={() =>
          void navigate({
            to: '/pipelines/$pipelineId/starts',
            params: { pipelineId: editor.pipelineId },
          })
        }
        onAdd={(kind) => {
          const made = withNewStep(config, kind, {
            picked: index,
            askedUserIds: [editor.userId],
          })

          setConfig(() => made.config)
          setSelected(`step:${made.name}`)
        }}
        onFile={(file) => void takeFile(file)}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="pb-settings max-h-[60%] shrink-0 overflow-y-auto border-b border-border px-4 py-3 max-md:max-h-none">
          {dropError ? <Notice tone="bad">{dropError}</Notice> : null}
          {step ? (
            <StepPart
              editor={editor}
              config={config}
              step={step}
              index={index}
              live={live}
            />
          ) : (
            <PipelinePart editor={editor} config={config} id={id} live={live} />
          )}
        </div>
        <TryResult />
        {step && isEffectStep(step) ? (
          <section
            aria-label={t('data.stepList.whatItDoes')}
            className="min-h-0 flex-1 overflow-auto bg-surface-muted p-4"
          >
            <EffectPanel
              step={step}
              rows={live.steps.at(index)?.rows}
              output={config.output}
              members={editor.members}
              destination={
                step.kind === 'notify'
                  ? nameOfDestination(step.notify.subscriptionId)
                  : undefined
              }
            />
          </section>
        ) : (
          <RowsPanel
            config={config}
            live={live}
            index={
              step ? index : id === 'inputs' ? -1 : config.steps.length - 1
            }
            reached={Boolean(step)}
            onChooseData={() => setSelected('inputs')}
          />
        )}
      </div>
    </div>
  )
}

function PartHeading({
  title,
  children,
}: {
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className="mb-3 flex min-h-7 items-center gap-2">
      <SectionHeading level="group" className="min-w-0 flex-1 truncate">
        {title}
      </SectionHeading>
      {children}
    </div>
  )
}

function StepPart({
  editor,
  config,
  step,
  index,
  live,
}: {
  editor: PipelineEditor
  config: PipelineConfig
  step: PipelineStep
  index: number
  live: LiveSteps
}) {
  const { setConfig, setSelected } = editor

  const change = (edit: (steps: PipelineStep[]) => PipelineStep[]) =>
    setConfig((c) => ({ ...c, steps: edit(c.steps) }))

  // The form says what is missing itself.
  const problems = editor
    .problemsOf(index)
    .filter((p) => !isNoCodeKind(step.kind) || !p.field.endsWith('.form'))

  const failed =
    live.failed?.step === step.name ? live.failed.message : undefined

  return (
    <>
      <PartHeading title={kindLabel(step)}>
        <StepMenu
          label={t('data.stepList.moreForStep', { n: index + 1 })}
          index={index}
          count={config.steps.length}
          convertible={isNoCodeKind(step.kind)}
          onMove={(by) => change((steps) => moveStep(steps, index, by))}
          onDuplicate={() => change((steps) => duplicateStep(steps, index))}
          onRemove={() => {
            change((steps) => removeStep(steps, index))
            const next = config.steps.at(index - 1)

            setSelected(index > 0 && next ? `step:${next.name}` : 'inputs')
          }}
          onConvert={() => change((steps) => convertToSql(steps, index))}
        />
      </PartHeading>
      <StepDetail
        // Another step starts with its own folds and typed text.
        key={index}
        config={config}
        index={index}
        workspaceId={editor.workspaceId}
        members={editor.members}
        runtime={editor.runtime.data}
        facts={live.facts}
        textColumns={live.textColumns}
        onChange={(next) => {
          change((steps) => updateStep(steps, index, next))

          if (next.name !== step.name) setSelected(`step:${next.name}`)
        }}
        onConvertToSql={() => change((steps) => convertToSql(steps, index))}
      />
      {problems.length ? (
        <ul className="m-0 mt-3 flex list-none flex-col gap-0.5 p-0 text-label text-danger-text">
          {problems.map((p) => (
            <li key={`${p.field}:${p.message}`}>{p.message}</li>
          ))}
        </ul>
      ) : null}
      {failed ? (
        <Notice tone="bad" className="mt-3">
          {failed}
        </Notice>
      ) : null}
    </>
  )
}

function PipelinePart({
  editor,
  config,
  id,
  live,
}: {
  editor: PipelineEditor
  config: PipelineConfig
  id: Selection
  live: LiveSteps
}) {
  const { setConfig, setSelected } = editor

  if (id === 'settings')
    return (
      <>
        <PartHeading title={t('data.stepList.kindSettings')} />
        <PipelineSettings editor={editor} config={config} />
      </>
    )

  if (id === 'output')
    return (
      <>
        <PartHeading title={t('data.stepList.kindOutput')} />
        <div className="max-w-[760px]">
          <OutputEditor
            value={outputDraftOf(config.output)}
            resultColumns={live.result?.columns ?? []}
            source={{
              workspaceId: editor.workspaceId,
              result: live.result,
              datasetIds: config.inputs.flatMap((input) =>
                input.datasetId ? [input.datasetId] : [],
              ),
            }}
            fieldErrors={outputErrorsOf(editor.errors)}
            onChange={(patch) =>
              setConfig((c) =>
                nextOutput(c, patch, editor.definition.data?.name ?? ''),
              )
            }
          />
          <FileOnlyParts config={config} />
        </div>
      </>
    )

  return (
    <>
      <PartHeading title={t('data.stepList.kindInputs')} />
      <InputsEditor
        inputs={config.inputs}
        onChange={(inputs) => setConfig((c) => ({ ...c, inputs }))}
      />
      {config.inputs.length > 1 ? (
        <p className="m-0 mt-2 text-label text-fg-muted">
          {t('data.stepList.firstDataStarts')}
        </p>
      ) : null}
      {live.failed && live.failed.step === null ? (
        <Notice tone="bad" className="mt-3">
          {live.failed.message}
        </Notice>
      ) : null}
      {config.parameters.length ? (
        <Button
          size="sm"
          variant="quiet"
          className="mt-2"
          onClick={() => setSelected('settings')}
        >
          {t('data.pipelineSteps.runParameters', {
            length: config.parameters.length,
          })}
        </Button>
      ) : null}
    </>
  )
}

/** What a version file can hold and this editor can't change. */
function FileOnlyParts({ config }: { config: PipelineConfig }) {
  return (
    <>
      {config.moreOutputs?.length ? (
        <p className="m-0 mt-3 text-label text-fg-muted">
          {t('data.stepList.moreOutputsInFile', {
            count: config.moreOutputs.length,
          })}
        </p>
      ) : null}
      {config.include?.length ? (
        <p className="m-0 mt-3 text-label text-fg-muted">
          {t('data.stepList.includesInFile', {
            sets: config.include.map((entry) => entry.set).join(', '),
          })}
        </p>
      ) : null}
    </>
  )
}
