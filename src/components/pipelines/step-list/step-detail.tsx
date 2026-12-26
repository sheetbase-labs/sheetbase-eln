import { useState } from 'react'

import { t } from '#/copy'
import {
  BoardButton,
  BoardCode,
  BoardInput,
} from '#/features/pipelines/board/board'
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
import { ChoiceCheckbox } from '#/components/ui/choice'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { PythonStepEditor } from '#/components/pipelines/python-editor'
import { SqlEditor } from '#/components/pipelines/sql-editor'
import type { PythonRuntimeInfo } from '#/components/pipelines/pipelines-data'
import type {
  PipelineConfig,
  PipelineNoCodeStep,
  PipelineStep,
} from '#/lib/pipelines/config'
import { isNoCodeKind } from '#/lib/pipelines/no-code/forms'
import type { NoCodeKind } from '#/lib/pipelines/no-code/forms'
import { noCodeStatement } from '#/lib/pipelines/no-code/generate'
import { sqlLines } from '#/lib/pipelines/no-code/format'
import {
  isDataStep,
  previousDataStep,
  withContract,
  withForm,
} from '#/lib/pipelines/step-list'
import { kindLabel } from './kinds'
import { NoCodeFormFields } from './no-code-form'
import { LakehouseStepBody, RemoteJobStepBody } from './remote-bodies'
import {
  ActionStepBody,
  AskStepBody,
  NotifyStepBody,
  PluginStepBody,
} from './step-bodies'
import { WebCallStepBody } from '#/components/pipelines/step-kinds/web-call/web-call-body'
import type { StepFacts } from './use-pipeline-editor'

export function StepDetail({
  config,
  index,
  workspaceId,
  members,
  runtime,
  facts,
  textColumns,
  onChange,
  onConvertToSql,
}: {
  config: PipelineConfig
  index: number
  workspaceId: string
  members: Record<string, string>
  runtime: PythonRuntimeInfo | undefined
  facts: Partial<Record<string, StepFacts>>
  textColumns: readonly string[]
  onChange: (step: PipelineStep) => void
  onConvertToSql: () => void
}) {
  const step = config.steps[index]
  const { inputs, parameters } = config
  const before = previousDataStep(config.steps, index)

  // The first step reads the first input.
  const source = before?.name ?? inputs.at(0)?.name
  const columns = source ? (facts[source]?.columns ?? []) : []

  const inputColumns = Object.fromEntries(
    inputs.map((input) => [input.name, facts[input.name]?.columns ?? []]),
  )

  return (
    <div className="pb-calc" data-testid="step-detail">
      {isNoCodeKind(step.kind) && 'form' in step ? (
        <NoCodeBody
          step={step}
          kind={step.kind}
          index={index}
          columns={columns}
          textColumns={textColumns}
          inputs={inputs}
          inputColumns={inputColumns}
          onChange={onChange}
          onConvertToSql={onConvertToSql}
        />
      ) : null}
      {step.kind === 'sql' ? (
        <SqlEditor
          aria-label={t('data.stepList.sqlCode', { n: index + 1 })}
          value={step.statement}
          rows={8}
          onChange={(statement) => onChange({ ...step, statement })}
        />
      ) : null}
      {step.kind === 'python' ? (
        <PythonStepEditor
          label={t('data.stepList.stepN', { n: index + 1 })}
          statement={step.statement}
          onStatementChange={(statement) => onChange({ ...step, statement })}
          contract={step.contract}
          onContractChange={(contract) =>
            onChange(withContract({ ...step }, contract))
          }
          inputs={inputs}
          parameters={parameters}
          hasPrevious={Boolean(before)}
          runtime={runtime}
          requirements={config.pythonRequirements}
        />
      ) : null}
      {step.kind === 'plugin' ? (
        <PluginStepBody
          plugin={step.plugin}
          index={index}
          steps={config.steps}
          inputs={inputs}
          parameters={parameters}
          onChange={(plugin) => onChange({ ...step, plugin })}
        />
      ) : null}
      {step.kind === 'lakehouse' ? (
        <LakehouseStepBody
          step={step}
          index={index}
          workspaceId={workspaceId}
          onChange={onChange}
        />
      ) : null}
      {step.kind === 'remote_job' ? (
        <RemoteJobStepBody
          step={step}
          index={index}
          workspaceId={workspaceId}
          onChange={onChange}
        />
      ) : null}
      {step.kind === 'web_call' ? (
        <WebCallStepBody
          call={step.webCall}
          onChange={(webCall) => onChange({ ...step, webCall })}
        />
      ) : null}
      {step.kind === 'ask' ? (
        <AskStepBody
          step={step}
          members={members}
          others={skippableSteps(config.steps, index, step.ask.skipSteps)}
          onChange={onChange}
        />
      ) : null}
      {step.kind === 'action' ? (
        <ActionStepBody
          step={step}
          workspaceId={workspaceId}
          parameters={parameters}
          columns={columns}
          onChange={onChange}
        />
      ) : null}
      {step.kind === 'notify' ? (
        <NotifyStepBody
          step={step}
          taken={config.steps.flatMap((s) =>
            s.kind === 'notify' && s !== step ? [s.notify.subscriptionId] : [],
          )}
          onChange={onChange}
        />
      ) : null}
      <StepIdentity
        step={step}
        others={config.steps}
        index={index}
        onChange={onChange}
      />
    </div>
  )
}

/** The steps after an ask, and any it already leaves out. */
function skippableSteps(
  steps: readonly PipelineStep[],
  index: number,
  skipSteps: readonly string[] | undefined,
) {
  const skipped = new Set(skipSteps)

  return steps.flatMap((step, position) =>
    position > index || skipped.has(step.name)
      ? [{ name: step.name, label: `${kindLabel(step)} · ${step.name}` }]
      : [],
  )
}

function StepIdentity({
  step,
  others,
  index,
  onChange,
}: {
  step: PipelineStep
  others: PipelineStep[]
  index: number
  onChange: (step: PipelineStep) => void
}) {
  const taken = others.some((s, i) => i !== index && s.name === step.name)

  return (
    <Collapsible defaultOpen={taken}>
      <CollapsibleTrigger className="text-fg-muted">
        {t('data.stepList.moreSettings')}
      </CollapsibleTrigger>
      <CollapsiblePanel className="flex flex-col gap-2 pt-2">
        <div className="frow">
          <label htmlFor={`step-name-${index}`}>
            {t('data.stepList.stepName')}
          </label>
          <div>
            <BoardInput
              id={`step-name-${index}`}
              mono
              aria-label={t('data.stepList.stepNameAria', { n: index + 1 })}
              aria-invalid={taken || undefined}
              value={step.name}
              onChange={(e) => onChange({ ...step, name: e.target.value })}
            />
            {taken ? (
              <div className="text-danger-text">
                {t('data.pipelineConfig.stepNamesMustUnique')}
              </div>
            ) : null}
          </div>
        </div>
        <div className="frow">
          <label htmlFor={`step-note-${index}`}>
            {t('data.stepList.stepNote')}
          </label>
          <BoardInput
            id={`step-note-${index}`}
            aria-label={t('data.stepList.stepNoteAria', { n: index + 1 })}
            placeholder={t('data.stepList.stepNoteHint')}
            value={step.note ?? ''}
            onChange={(e) => {
              const { note: _note, ...rest } = step

              onChange(
                e.target.value ? { ...rest, note: e.target.value } : rest,
              )
            }}
          />
        </div>
        {isDataStep(step) ? (
          <ChoiceCheckbox
            variant="plain"
            title={t('data.stepList.onlyIfRows')}
            checked={Boolean(step.onlyIfRows)}
            onCheckedChange={(on) => {
              const { onlyIfRows: _old, ...rest } = step

              onChange(on ? { ...rest, onlyIfRows: true } : rest)
            }}
          >
            {t('data.stepList.onlyIfRowsHint')}
          </ChoiceCheckbox>
        ) : null}
      </CollapsiblePanel>
    </Collapsible>
  )
}

function NoCodeBody({
  step,
  kind,
  index,
  columns,
  textColumns,
  inputs,
  inputColumns,
  onChange,
  onConvertToSql,
}: {
  step: PipelineNoCodeStep
  kind: NoCodeKind
  index: number
  columns: string[]
  textColumns: readonly string[]
  inputs: Array<{ name: string }>
  inputColumns: Record<string, string[]>
  onChange: (step: PipelineStep) => void
  onConvertToSql: () => void
}) {
  const [asking, setAsking] = useState(false)
  const made = noCodeStatement(kind, step.form)

  return (
    <>
      <NoCodeFormFields
        kind={kind}
        form={step.form}
        columns={columns}
        textColumns={textColumns}
        inputs={inputs}
        inputColumns={inputColumns}
        onChange={(form) => onChange(withForm(step, form))}
      />
      <Collapsible>
        <CollapsibleTrigger className="text-fg-muted">
          {t('data.stepList.generatedSql')}
        </CollapsibleTrigger>
        <CollapsiblePanel className="flex flex-col gap-2 pt-2">
          <BoardCode
            label={t('data.stepList.generatedSqlAria', { n: index + 1 })}
            lines={sqlLines(made.ok ? made.statement : step.statement)}
          />
          <div>
            <BoardButton size="sm" icon="code" onClick={() => setAsking(true)}>
              {t('data.stepList.editAsSql')}
            </BoardButton>
          </div>
        </CollapsiblePanel>
      </Collapsible>
      {made.ok ? null : (
        <p className="m-0 text-label text-warn-text" role="status">
          {made.reason}
        </p>
      )}
      <ConfirmDialog open={asking} onOpenChange={setAsking}>
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('data.stepList.editAsSqlTitle', { n: index + 1 })}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {t('data.stepList.editAsSqlBody')}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction
              onClick={() => {
                setAsking(false)
                onConvertToSql()
              }}
            >
              {t('data.stepList.editAsSqlConfirm')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </>
  )
}
