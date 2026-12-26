import { useRef, useState } from 'react'

import { t } from '#/copy'
import {
  BoardRail,
  BoardRailItem,
  BoardStatus,
} from '#/features/pipelines/board/board'
import type { PipelineConfig, PipelineStepKind } from '#/lib/pipelines/config'
import { useOutputMisfit } from '#/components/pipelines/output-editor'
import { useEditorRows } from '#/components/pipelines/use-editor-rows'
import { AddStepMenu } from './add-step-menu'
import { KIND_META, kindLabel, stepSummary } from './kinds'
import { outputSummary } from './step-edits'
import { runStateStatus } from './step-status'
import type { LiveSteps } from './use-live-steps'
import type { PipelineEditor, Selection } from './use-pipeline-editor'

const FILES = '.py,.sql,.ipynb'

export function StepRail({
  editor,
  config,
  live,
  selected,
  startsText,
  dataText,
  destinationLabel,
  onSelect,
  onStarts,
  onAdd,
  onFile,
}: {
  editor: PipelineEditor
  config: PipelineConfig
  live: LiveSteps
  selected: Selection
  startsText: string
  dataText: string
  destinationLabel: (id: string) => string | undefined
  onSelect: (id: Selection) => void
  onStarts: () => void
  onAdd: (kind: PipelineStepKind) => void
  onFile: (file: File) => void
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [dropping, setDropping] = useState(false)
  const firstInput = config.inputs.at(0)
  const { rows: stepRows } = useEditorRows(config.steps, () => undefined)

  const misfit = useOutputMisfit(config.output, live.result?.columns)

  const problemIn = (prefix: string) =>
    editor.errors.some((error) => error.field.startsWith(prefix))

  return (
    <BoardRail
      label={t('data.stepList.heading')}
      className={dropping ? 'dropping' : undefined}
      onDragOver={(event) => {
        event.preventDefault()
        setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDropping(false)
        const file = event.dataTransfer.files.item(0)

        if (file) onFile(file)
      }}
    >
      <BoardRailItem
        icon="clock"
        kind={t('data.stepList.kindStarts')}
        summary={startsText}
        selected={false}
        label={t('data.stepList.startsAria')}
        onSelect={onStarts}
      />
      <BoardRailItem
        icon="database"
        kind={t('data.stepList.kindInputs')}
        summary={dataText}
        count={
          firstInput && config.inputs.length === 1
            ? live.previews[firstInput.name]?.rowCount.toLocaleString()
            : undefined
        }
        bad={problemIn('inputs')}
        selected={selected === 'inputs'}
        label={t('data.stepList.inputsAria')}
        onSelect={() => onSelect('inputs')}
      />
      {stepRows.map(({ id, value: step }, index) => {
        const rows = live.steps[index]
        const run = editor.runStates[step.name]
        const shown = runStateStatus(run, editor.draft?.version ?? 1)

        const count = rows.own ? rows.rows?.rowCount : undefined

        return (
          <BoardRailItem
            key={id}
            icon={KIND_META[step.kind].icon}
            kind={kindLabel(step)}
            summary={stepSummary(step, {
              members: editor.members,
              destinationName: destinationLabel,
            })}
            count={count?.toLocaleString()}
            countWarn={step.kind === 'check_ranges' && Boolean(count)}
            state={
              run === 'failed' || run === 'waiting' ? (
                <BoardStatus tone={shown.tone}>{shown.label}</BoardStatus>
              ) : undefined
            }
            bad={
              problemIn(`steps[${index}]`) || live.failed?.step === step.name
            }
            selected={selected === `step:${step.name}`}
            label={t('data.stepList.stepAria', {
              n: index + 1,
              name: step.name,
            })}
            onSelect={() => onSelect(`step:${step.name}`)}
          />
        )
      })}
      <div className="flex shrink-0 items-center px-2 py-1.5">
        <AddStepMenu
          count={config.steps.length}
          onAdd={onAdd}
          onChooseFile={() => fileInput.current?.click()}
        />
        <input
          ref={fileInput}
          type="file"
          accept={FILES}
          className="sr-only"
          tabIndex={-1}
          aria-label={t('data.stepList.dropFileAria')}
          onChange={(event) => {
            const file = event.target.files?.item(0)

            if (file) onFile(file)
            event.target.value = ''
          }}
        />
      </div>
      <div className="pb-rail-end">
        <BoardRailItem
          icon="download"
          kind={t('data.stepList.kindOutput')}
          summary={outputSummary(config.output)}
          count={
            config.output.mode === 'none'
              ? undefined
              : live.result?.rowCount.toLocaleString()
          }
          bad={problemIn('output') || misfit}
          selected={selected === 'output'}
          label={t('data.stepList.outputAria')}
          onSelect={() => onSelect('output')}
        />
        <BoardRailItem
          icon="settings"
          kind={t('data.stepList.kindSettings')}
          summary={config.description || t('data.stepList.settingsSummary')}
          bad={problemIn('parameters') || problemIn('description')}
          selected={selected === 'settings'}
          label={t('data.stepList.settingsAria')}
          onSelect={() => onSelect('settings')}
        />
      </div>
    </BoardRail>
  )
}
