import { validatePipelineActions } from './actions'
import {
  PIPELINE_CONFIG_VERSION,
  pipelineActionSteps,
  stepRuns,
  validatePipelineConfig,
} from './config'
import type {
  ConfigError,
  PipelineCodeStep,
  PipelineConfig,
  PipelineDataStep,
  PipelineInput,
  PipelineLakehouseStep,
  PipelineRemoteJobStep,
  PipelineMode,
  PipelineOutput,
  PipelineParameter,
  PipelinePluginStep,
  PipelineStep,
  PipelineStepAction,
  PipelineStepConfirm,
  PipelineStepNotify,
} from './config'
import type { PythonContract } from './python'
import type { PipelineWebCall } from './web-call'

export interface PipelineConfigView {
  configVersion: typeof PIPELINE_CONFIG_VERSION
  mode: PipelineMode
  description?: string
  pythonRuntime?: string
  pythonRequirements?: string[]
  parameters: PipelineParameter[]
  inputs: PipelineInput[]
  transform: {
    language: 'sql' | 'python' | 'none'
    statement: string
    contract?: PythonContract

    name?: string
    note?: string
  }
  steps?: PipelineViewStep[]
  actions?: Array<PipelineStepAction & { name: string; note?: string }>
  notifications?: Array<PipelineStepNotify & { name?: string; note?: string }>
  output: PipelineOutput
}

export interface PipelineViewStep {
  name: string
  language: 'sql' | 'python' | 'plugin' | 'web_call'

  statement: string
  plugin?: PipelinePluginStep
  webCall?: PipelineWebCall
  contract?: PythonContract

  confirm?: PipelineStepConfirm

  dataName?: string
  note?: string
  onlyIfRows?: boolean
}

export const ANALYSIS_STEP_NAME = 'analysis'

export function shownStepName(askName: string): string {
  return `${askName.slice(0, 42)}_shown`
}

type ViewDataStep = Exclude<
  PipelineDataStep,
  PipelineLakehouseStep | PipelineRemoteJobStep
>

function isData(step: PipelineStep | undefined): step is ViewDataStep {
  return (
    step?.kind === 'sql' ||
    step?.kind === 'python' ||
    step?.kind === 'plugin' ||
    step?.kind === 'web_call'
  )
}

export function viewSupported(config: PipelineConfig): boolean {
  let effects = false

  for (const [index, step] of config.steps.entries()) {
    if (step.kind === 'lakehouse' || step.kind === 'remote_job') return false

    if (step.kind === 'action' || step.kind === 'notify') {
      effects = true
      continue
    }

    if (effects) return false

    if (step.kind === 'ask' && !isData(config.steps[index - 1])) return false
  }

  return true
}

function viewStep(
  step: ViewDataStep,
  ask?: Extract<PipelineStep, { kind: 'ask' }>,
): PipelineViewStep {
  const view: PipelineViewStep = {
    name: ask ? ask.name : step.name,

    language:
      stepRuns(step.kind) === 'plugin'
        ? 'plugin'
        : stepRuns(step.kind) === 'web_call'
          ? 'web_call'
          : stepRuns(step.kind) === 'python'
            ? 'python'
            : 'sql',
    statement:
      step.kind === 'plugin' || step.kind === 'web_call' ? '' : step.statement,
  }

  if (step.kind === 'plugin') view.plugin = step.plugin

  if (step.kind === 'web_call') view.webCall = step.webCall

  if (step.kind === 'python' && step.contract) view.contract = step.contract

  if (ask) {
    view.confirm = ask.ask
    view.dataName = step.name
  }

  if (step.note) view.note = step.note

  if (step.onlyIfRows) view.onlyIfRows = true

  return view
}

export function configView(config: PipelineConfig): PipelineConfigView {
  const view: PipelineConfigView = {
    configVersion: PIPELINE_CONFIG_VERSION,
    mode: config.mode,
    parameters: config.parameters,
    inputs: config.inputs,
    transform: { language: 'none', statement: '' },
    output: config.output,
  }

  if (config.description !== undefined) view.description = config.description

  if (config.pythonRuntime !== undefined)
    view.pythonRuntime = config.pythonRuntime

  if (config.pythonRequirements !== undefined)
    view.pythonRequirements = config.pythonRequirements

  const steps: PipelineViewStep[] = []
  const actions: NonNullable<PipelineConfigView['actions']> = []
  const notifications: NonNullable<PipelineConfigView['notifications']> = []

  for (let index = 0; index < config.steps.length; index++) {
    const step = config.steps[index]

    if (step.kind === 'action') {
      actions.push(
        noted<ViewAction>({ name: step.name, ...step.action }, step.note),
      )
      continue
    }

    if (step.kind === 'notify') {
      notifications.push(
        noted<ViewNotify>({ name: step.name, ...step.notify }, step.note),
      )
      continue
    }

    if (
      step.kind === 'ask' ||
      step.kind === 'lakehouse' ||
      step.kind === 'remote_job'
    )
      continue
    const next = config.steps.at(index + 1)
    const ask = next?.kind === 'ask' ? next : undefined

    if (
      index === 0 &&
      !ask &&
      !step.onlyIfRows &&
      (step.kind === 'sql' || step.kind === 'python')
    ) {
      view.transform = {
        language: step.kind,
        statement: step.statement,
        name: step.name,
      }

      if (step.kind === 'python' && step.contract)
        view.transform.contract = step.contract

      if (step.note) view.transform.note = step.note
      continue
    }

    steps.push(viewStep(step, ask))
  }

  if (steps.length) view.steps = steps

  if (actions.length) view.actions = actions

  if (notifications.length) view.notifications = notifications

  return view
}

function notifyName(index: number, taken: Set<string>): string {
  let name = `notify_${index + 1}`

  for (let n = 2; taken.has(name); n++) name = `notify_${index + 1}_${n}`

  return name
}

export function configFromView(view: PipelineConfigView): PipelineConfig {
  return storedFromView(view).config
}

export function viewConfigErrors(view: PipelineConfigView): ConfigError[] {
  const { config, origins } = storedFromView(view)

  const actionMessages = new Set(
    validatePipelineActions(pipelineActionSteps(config)),
  )

  return validatePipelineConfig(config).map((error) => {
    if (error.field === 'steps' && actionMessages.has(error.message))
      return { ...error, field: 'actions' }

    const match = /^steps\[(\d+)\](.*)$/.exec(error.field)
    const origin = match ? origins[Number(match[1])] : undefined

    if (!match || !origin) return error

    const rest = match[2]
      .replace(/^\.ask/, '.confirm')
      .replace(/^\.(action|notify)/, '')

    return { ...error, field: `${origin}${rest}` }
  })
}

interface StoredView {
  config: PipelineConfig
  origins: string[]
}

type ViewAction = NonNullable<PipelineConfigView['actions']>[number]

type ViewNotify = NonNullable<PipelineConfigView['notifications']>[number]

function noted<T extends { note?: string }>(item: T, note?: string): T {
  if (note) item.note = note

  return item
}

function contracted(
  step: PipelineCodeStep,
  contract?: PythonContract,
): PipelineStep {
  if (contract) step.contract = contract

  return step
}

function storedFromView(view: PipelineConfigView): StoredView {
  const steps: PipelineStep[] = []

  const origins: string[] = []

  if (view.transform.language !== 'none') {
    const name = view.transform.name ?? ANALYSIS_STEP_NAME
    const { statement, note } = view.transform

    steps.push(
      noted<PipelineStep>(
        view.transform.language === 'python'
          ? contracted(
              { name, kind: 'python', statement },
              view.transform.contract,
            )
          : { name, kind: 'sql', statement },
        note,
      ),
    )
    origins.push('transform')
  }

  for (const [index, step] of (view.steps ?? []).entries()) {
    const dataName = step.confirm
      ? (step.dataName ?? shownStepName(step.name))
      : step.name

    const data: PipelineDataStep =
      step.language === 'plugin'
        ? {
            name: dataName,
            kind: 'plugin',
            plugin: step.plugin ?? { operation: '', arguments: {} },
          }
        : step.language === 'web_call'
          ? {
              name: dataName,
              kind: 'web_call',
              webCall: step.webCall ?? {
                connection: '',
                method: 'GET',
                path: '/',
              },
            }
          : step.language === 'python'
            ? {
                name: dataName,
                kind: 'python',
                statement: step.statement,
              }
            : { name: dataName, kind: 'sql', statement: step.statement }

    if (data.kind === 'python' && step.contract) data.contract = step.contract

    if (step.onlyIfRows) data.onlyIfRows = true

    steps.push(noted(data, step.note))
    origins.push(`steps[${index}]`)

    if (step.confirm) {
      steps.push({ name: step.name, kind: 'ask', ask: step.confirm })
      origins.push(`steps[${index}]`)
    }
  }

  for (const action of view.actions ?? []) {
    const { name, note, ...settings } = action

    steps.push(
      noted<PipelineStep>({ name, kind: 'action', action: settings }, note),
    )
    origins.push('actions')
  }

  const taken = new Set(steps.map((step) => step.name))

  for (const [index, target] of (view.notifications ?? []).entries()) {
    const { name, note, ...settings } = target
    const stepName = name ?? notifyName(index, taken)
    taken.add(stepName)
    steps.push(
      noted<PipelineStep>(
        { name: stepName, kind: 'notify', notify: settings },
        note,
      ),
    )
    origins.push('notifications')
  }

  const config: PipelineConfig = {
    configVersion: PIPELINE_CONFIG_VERSION,
    mode: view.mode,
    parameters: view.parameters,
    inputs: view.inputs,
    steps,
    output: view.output,
  }

  if (view.description !== undefined) config.description = view.description

  if (view.pythonRuntime !== undefined)
    config.pythonRuntime = view.pythonRuntime

  if (view.pythonRequirements !== undefined)
    config.pythonRequirements = view.pythonRequirements

  return { config, origins }
}
