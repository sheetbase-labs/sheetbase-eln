import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { t } from '#/copy'
import { Banner } from '#/components/ui/alert'
import { ChoiceCheckbox } from '#/components/ui/choice'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import type { PickerOption } from '#/components/record-picker/entity-picker'
import { personOption } from '#/components/record-picker/entity-options'
import { ArgumentField } from '#/components/pipelines/plugin-steps-editor'
import { pluginStepSources } from '#/components/pipelines/plugin-step-sources'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'
import { parsePluginName } from '#/lib/extensions/points'
import type { OperationInput } from '#/lib/operations/descriptor'
import { pipelineActions } from '#/lib/operations/registry'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  CONFIRM_NO_ANSWER_OUTCOMES,
  MAX_CONFIRM_QUESTION,
} from '#/lib/pipelines/config'
import type {
  ConfirmNoAnswerOutcome,
  PipelineInput,
  PipelineParameter,
  PipelinePluginStep,
  PipelineStep,
  PipelineStepAction,
} from '#/lib/pipelines/config'
import { ACTION_AREA_FACET, actionOptions } from './action-options'
import { AskFields } from './ask-fields'
import { destinationName } from './destination-name'
import type { Destination } from './destination-name'
import { pluginLabel } from './kinds'

const OUTCOME_LABELS: Record<ConfirmNoAnswerOutcome, string> = {
  reask: t('data.stepsEditor.askAgain'),
  apply: t('data.stepsEditor.applyStep'),
  fail: t('data.stepsEditor.failRun'),
}

export function useNotificationDestinations() {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'notification-destinations', 'all'],
    queryFn: () =>
      notebookDataClient.list<Destination>(
        'webhook_subscriptions',
        '?select=id,key,description,status&order=key.asc',
      ),
    staleTime: 60_000,
  })
}

export { destinationName } from './destination-name'

export type { Destination } from './destination-name'

export function AskStepBody({
  step,
  others,
  members,
  onChange,
}: {
  step: Extract<PipelineStep, { kind: 'ask' }>

  /** Steps a person can leave out by skipping. */
  others: ReadonlyArray<{ name: string; label: string }>
  members: Record<string, string>
  onChange: (step: Extract<PipelineStep, { kind: 'ask' }>) => void
}) {
  const { ask } = step
  const memberIds = Object.keys(members)
  const skipped = new Set(ask.skipSteps)

  const patch = (next: Partial<typeof ask>) =>
    onChange({ ...step, ask: { ...ask, ...next } })

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label={t('data.stepList.question')} className="sm:col-span-2">
        <Input
          aria-label={t('data.stepList.question')}
          placeholder={t('data.stepList.questionHint')}
          maxLength={MAX_CONFIRM_QUESTION}
          value={ask.question ?? ''}
          onChange={(e) => patch({ question: e.target.value || undefined })}
        />
      </Field>
      <AskFields fields={ask.fields} onChange={(fields) => patch({ fields })} />
      <Field label={t('data.stepsEditor.asked')}>
        <PickerSelect
          noun="member"
          aria-label={t('data.stepList.askedPerson')}
          value={ask.askedUserIds[0] ?? ''}
          onChange={(id) => patch({ askedUserIds: id ? [id] : [] })}
          options={memberIds.map((id) => personOption(id, members[id]))}
        />
      </Field>
      <Field label={t('data.stepsEditor.ifNobodyAnswers')}>
        <Select
          aria-label={t('data.stepsEditor.ifNobodyAnswers')}
          value={ask.noAnswer ?? 'reask'}
          onChange={(e) => {
            const noAnswer = CONFIRM_NO_ANSWER_OUTCOMES.find(
              (o) => o === e.target.value,
            )

            if (noAnswer) patch({ noAnswer })
          }}
        >
          {CONFIRM_NO_ANSWER_OUTCOMES.map((outcome) => (
            <option key={outcome} value={outcome}>
              {OUTCOME_LABELS[outcome]}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={t('data.stepList.expiresAfter')}
        hint={t('data.stepList.expiresHint')}
      >
        <Input
          inputMode="numeric"
          aria-label={t('data.stepList.expiresAfter')}
          value={ask.expiresHours ?? ''}
          onChange={(e) => {
            const hours = Number(e.target.value)

            if (e.target.value === '') {
              const { expiresHours: _e, ...rest } = ask

              onChange({ ...step, ask: rest })
            } else if (Number.isInteger(hours) && hours > 0)
              patch({ expiresHours: hours })
          }}
        />
      </Field>
      {others.length ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0 sm:col-span-2">
          <legend className="mb-1.5 p-0 text-label font-medium">
            {t('data.stepsEditor.skippingLeavesOut')}
          </legend>
          {others.map((other) => (
            <ChoiceCheckbox
              key={other.name}
              variant="plain"
              title={other.label}
              checked={skipped.has(other.name)}
              onCheckedChange={(on) =>
                patch({
                  skipSteps: on
                    ? [...(ask.skipSteps ?? []), other.name]
                    : ask.skipSteps?.filter((name) => name !== other.name),
                })
              }
            />
          ))}
        </fieldset>
      ) : null}
    </div>
  )
}

export function NotifyStepBody({
  step,
  taken,
  onChange,
}: {
  step: Extract<PipelineStep, { kind: 'notify' }>

  taken: string[]
  onChange: (step: Extract<PipelineStep, { kind: 'notify' }>) => void
}) {
  const destinations = useNotificationDestinations()
  const list = destinations.data ?? []
  const usedElsewhere = new Set(taken)

  return (
    <div className="flex flex-col gap-2">
      <Field label={t('data.stepList.notifyDestination')}>
        <Select
          aria-label={t('data.stepList.notifyDestination')}
          value={step.notify.subscriptionId}
          onChange={(e) =>
            onChange({
              ...step,
              notify: { ...step.notify, subscriptionId: e.target.value },
            })
          }
        >
          <option value="">{t('data.stepList.chooseDestination')}</option>
          {list
            .filter(
              (d) =>
                d.id === step.notify.subscriptionId || !usedElsewhere.has(d.id),
            )
            .map((d) => (
              <option key={d.id} value={d.id}>
                {destinationName(d)}
                {d.status === 'active' ? '' : ` (${d.status})`}
              </option>
            ))}
        </Select>
      </Field>
      {destinations.isSuccess && list.length === 0 ? (
        <p className="m-0 text-label text-fg-muted">
          {t('data.stepList.noDestinations')}
        </p>
      ) : null}
      <p className="m-0 text-label text-fg-muted">
        {t('data.stepList.notifyWhen')}
      </p>
    </div>
  )
}

function inputOf(
  argument: ReturnType<typeof pipelineActions>[number]['arguments'][number],
): OperationInput {
  const type =
    argument.type === 'boolean'
      ? 'bool'
      : argument.type === 'integer' || argument.type === 'bigint'
        ? 'int'
        : argument.type === 'numeric'
          ? 'num'
          : 'text'

  const input: OperationInput = {
    name: argument.name,
    type,
    required: argument.required,
  }

  if (argument.nullable) input.nullable = true

  return input
}

/** The first sentence; the rest names arguments for people who write code. */
function plainDescription(description: string): string {
  const first = description.split(/(?<=\.)\s/)[0]

  return first.includes('`') ? '' : first
}

type ActionDefinition = ReturnType<typeof pipelineActions>[number]

function ActionPicker({
  action,
  definitions,
  onChange,
}: {
  action: PipelineStepAction
  definitions: ActionDefinition[]
  onChange: (next: Partial<PipelineStepAction>) => void
}) {
  const options = useMemo(() => actionOptions(definitions), [definitions])
  const definition = definitions.find((d) => d.operation === action.operation)

  return (
    <>
      <Field label={t('data.stepList.actionWhich')}>
        <PickerSelect
          noun={t('data.stepList.actionNoun')}
          aria-label={t('data.stepList.actionWhich')}
          title={t('data.stepList.chooseAction')}
          placeholder={t('data.stepList.chooseAction')}
          options={options}
          facets={[
            { key: ACTION_AREA_FACET, label: t('data.stepList.actionArea') },
          ]}
          value={action.operation}
          selected={
            action.operation && !definition
              ? { id: action.operation, label: action.operation }
              : undefined
          }
          onChange={(operation) => {
            const next = definitions.find((d) => d.operation === operation)

            onChange({
              operation,
              arguments: {},
              mode: next?.proposalKind ? 'propose' : 'execute',
            })
          }}
        />
      </Field>
      {action.operation && !definition ? (
        <Banner tone="warn" title={t('data.pluginSteps.missing')}>
          {t('data.pluginSteps.missingBody', { operation: action.operation })}
        </Banner>
      ) : null}
    </>
  )
}

function ActionMode({
  mode,
  onChange,
}: {
  mode: 'propose' | 'execute'
  onChange: (mode: 'propose' | 'execute') => void
}) {
  return (
    <Field label={t('data.stepList.actionMode')}>
      <Select
        aria-label={t('data.stepList.actionMode')}
        value={mode}
        onChange={(e) =>
          onChange(e.target.value === 'propose' ? 'propose' : 'execute')
        }
      >
        <option value="propose">{t('data.stepList.modePropose')}</option>
        <option value="execute">{t('data.stepList.modeDo')}</option>
      </Select>
    </Field>
  )
}

export function ActionStepBody({
  step,
  workspaceId,
  parameters,
  columns,
  onChange,
}: {
  step: Extract<PipelineStep, { kind: 'action' }>
  workspaceId: string
  /** Columns of the rows that reach the step. */
  columns: readonly string[]
  parameters: PipelineParameter[]
  onChange: (step: Extract<PipelineStep, { kind: 'action' }>) => void
}) {
  const points = useExtensionPoints()

  const definitions = useMemo(
    () => pipelineActions(workspaceId),

    [workspaceId, points.descriptors],
  )

  const { action } = step

  // Fields filled in before stay in view; one being typed in stays where it is.
  const [opened] = useState(() => new Set(Object.keys(action.arguments)))
  const definition = definitions.find((d) => d.operation === action.operation)
  const canPropose = Boolean(definition?.proposalKind)

  const set = (next: Partial<PipelineStepAction>) =>
    onChange({ ...step, action: { ...action, ...next } })

  const fields = (definition?.arguments ?? []).filter((a) => !a.server)

  const inView = (a: (typeof fields)[number]) =>
    a.required || opened.has(a.name)

  const main = fields.filter(inView)
  const optional = fields.filter((a) => !inView(a))

  const field = (argument: (typeof fields)[number]) => (
    <ArgumentField
      key={argument.name}
      input={inputOf(argument)}
      isTable={false}
      value={action.arguments[argument.name]}
      parameters={parameters}
      tableSources={[]}
      rows={Boolean(action.forEach)}
      columns={columns}
      onChange={(value) => {
        const next = { ...action.arguments }

        if (value === undefined) delete next[argument.name]
        else next[argument.name] = value
        set({ arguments: next })
      }}
    />
  )

  return (
    <div className="flex flex-col gap-3">
      <ActionPicker action={action} definitions={definitions} onChange={set} />
      {definition ? (
        <p className="m-0 text-label text-fg-muted">
          {plainDescription(definition.description)}
        </p>
      ) : null}
      {definition ? (
        <>
          {canPropose ? (
            <ActionMode
              mode={action.mode ?? 'execute'}
              onChange={(next) => set({ mode: next })}
            />
          ) : null}
          <ChoiceCheckbox
            variant="plain"
            title={t('data.stepList.forEachRow')}
            checked={Boolean(action.forEach)}
            onCheckedChange={(on) => {
              const { forEach: _f, ...rest } = action

              onChange({
                ...step,
                action: on ? { ...rest, forEach: { $ref: 'previous' } } : rest,
              })
            }}
          />
          {main.length ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {main.map(field)}
            </div>
          ) : null}
          {optional.length ? (
            <Collapsible
              // Another action starts with its own fields folded.
              key={definition.operation}
            >
              <CollapsibleTrigger className="text-fg-muted">
                {t('data.stepList.moreFields', { count: optional.length })}
              </CollapsibleTrigger>
              <CollapsiblePanel className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                {optional.map(field)}
              </CollapsiblePanel>
            </Collapsible>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

export function PluginStepBody({
  plugin,
  index,
  steps,
  inputs,
  parameters,
  onChange,
}: {
  plugin: PipelinePluginStep
  index: number
  steps: PipelineStep[]
  inputs: PipelineInput[]
  parameters: PipelineParameter[]
  onChange: (plugin: PipelinePluginStep) => void
}) {
  const points = useExtensionPoints()

  const pluginSteps = points.descriptors.filter(
    (d) => points.callables.get(d.name)?.point === 'pipeline-steps',
  )

  const pluginOptions = pluginSteps.map((entry): PickerOption => ({
    id: entry.name,
    label: entry.label,
    detail: entry.description,
    icon: 'puzzle',
    keywords: [entry.name],
  }))

  const operation = plugin.operation
  const descriptor = points.descriptors.find((d) => d.name === operation)
  const args = plugin.arguments
  const known = pluginSteps.some((entry) => entry.name === operation)
  const tableNames = new Set(points.callables.get(operation)?.tableNames ?? [])

  const earlier = steps
    .slice(0, index)
    .filter(
      (s) => s.kind !== 'action' && s.kind !== 'notify' && s.kind !== 'ask',
    )

  const sources = pluginStepSources({
    hasPrevious: earlier.length > 0,
    transformRuns: earlier.length > 0,
    inputs,
    earlier: earlier.map((s) => s.name),
  })

  return (
    <div className="flex flex-col gap-3">
      <Field label={t('data.stepsEditor.pluginStepWhich')}>
        <PickerSelect
          noun={t('data.pluginSteps.noun')}
          aria-label={t('data.stepsEditor.pluginStepWhich')}
          title={t('data.pluginSteps.chooseTitle')}
          placeholder={t('data.pluginSteps.choose')}
          options={pluginOptions}
          value={operation}
          selected={
            operation && !known
              ? { id: operation, label: pluginLabel(operation), icon: 'puzzle' }
              : undefined
          }
          onChange={(next) => {
            onChange({
              operation: next,
              arguments: Object.fromEntries(
                (points.callables.get(next)?.tableNames ?? []).map((table) => [
                  table,
                  { $ref: sources.at(0)?.ref ?? 'previous' },
                ]),
              ),
            })
          }}
        />
      </Field>
      {pluginSteps.length === 0 ? (
        <p className="m-0 text-label text-fg-muted">
          {t('data.pluginSteps.noPlugins')}
        </p>
      ) : null}
      {operation && !descriptor ? (
        <Banner tone="warn" title={t('data.pluginSteps.missing')}>
          {t('data.pluginSteps.missingBody', {
            operation: parsePluginName(operation) ? operation : '',
          })}
        </Banner>
      ) : null}
      {descriptor ? (
        <p className="m-0 text-label text-fg-muted">{descriptor.description}</p>
      ) : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(descriptor?.inputs ?? []).map((input) => (
          <ArgumentField
            key={input.name}
            input={input}
            isTable={tableNames.has(input.name)}
            value={args[input.name]}
            parameters={parameters}
            tableSources={sources}
            onChange={(value) => {
              const next = { ...args }

              if (value === undefined) delete next[input.name]
              else next[input.name] = value
              onChange({ operation, arguments: next })
            }}
          />
        ))}
      </div>
    </div>
  )
}
