import { z } from 'zod'
import type { PipelineConfig, PipelineStepKind } from './config'
import type {
  PipelineRunLogWire,
  PipelineRunPromptWire,
  PipelineRunStatus,
} from './types'
import { t } from '#/copy'
import { humaniseStepName } from './step-title'

export type RunStepState =
  'done' | 'failed' | 'waiting' | 'running' | 'not_started'

export interface RunStep {
  index: number
  name: string

  label: string
  kind: string
  state: RunStepState

  note: string
}

const NOTE: Record<RunStepState, string> = {
  done: '',
  failed: 'stopped here',
  waiting: t('data.runSteps.waitingPerson'),
  running: t('data.runSteps.running'),
  not_started: t('data.runSteps.notStarted'),
}

const KIND_LABEL: Record<PipelineStepKind, string> = {
  filter: t('data.noCode.kindFilter'),
  join: t('data.noCode.kindJoin'),
  calculate: t('data.noCode.kindCalculate'),
  check_ranges: t('data.noCode.kindCheckRanges'),
  flag: t('data.noCode.kindFlag'),
  sql: 'SQL',
  python: 'Python',
  plugin: t('data.runSteps.kindPlugin'),
  lakehouse: t('features.pipelineRemote.kinds.lakehouse'),
  remote_job: t('features.pipelineRemote.kinds.remoteJob'),
  web_call: t('features.pipelineConnections.kind.label'),
  ask: t('data.runSteps.kindAsk'),
  action: t('data.runSteps.kindAction'),
  notify: t('data.runSteps.kindNotify'),
}

/** Every step had finished; the rows could not be saved. */
const SAVING_FAILED: ReadonlySet<string> = new Set([
  'contract_blocked',
  'dataset_commit_failed',
  'output_column_mapping',
  'output_schema_not_found',
  'output_target_not_found',
  'output_value_invalid',
])

/** The run was refused before its first step. */
const NEVER_STARTED: ReadonlySet<string> = new Set([
  'input_not_found',
  'input_too_large',
  'invalid_configuration',
  'invalid_run_request',
])

function declared(
  config: Partial<PipelineConfig>,
): Array<{ name: string; kind: string; atEnd: boolean }> {
  return (config.steps ?? []).map((step) => ({
    name: step.name,
    kind: KIND_LABEL[step.kind],
    atEnd: step.kind === 'action' || step.kind === 'notify',
  }))
}

export function runSteps(
  config: Partial<PipelineConfig>,
  run: { status: PipelineRunStatus; error_code?: string | null },
  logs: PipelineRunLogWire[],
  prompt?: Pick<PipelineRunPromptWire, 'step_id'>,

  job?: { step_name: string },
): RunStep[] {
  const steps = declared(config)

  const named = (name: string) =>
    steps.findIndex((step) => step.name.toLowerCase() === name.toLowerCase())

  let reached = steps.length
  let state: RunStepState = 'done'

  if (run.status === 'waiting') {
    reached = Math.max(
      prompt ? named(prompt.step_id) : job ? named(job.step_name) : -1,
      0,
    )
    state = 'waiting'
  } else if (run.status === 'failed' || run.status === 'cancelled') {
    const error = [...logs].reverse().find((entry) => entry.level === 'error')

    const detailStep = z.string().safeParse(error?.detail.step)
    const fromDetail = detailStep.success ? named(detailStep.data) : -1

    const fromMessage = error
      ? steps.findIndex((step) => error.message.includes(step.name))
      : -1

    // A person stopped it, or nobody answered: it got as far as the question.
    const asked = !error && prompt ? named(prompt.step_id) : -1

    const at = Math.max(fromDetail, fromMessage, asked)

    reached = SAVING_FAILED.has(run.error_code ?? '')
      ? steps.length
      : Math.max(at, 0)
    state =
      run.status === 'failed' &&
      !(at < 0 && NEVER_STARTED.has(run.error_code ?? ''))
        ? 'failed'
        : 'not_started'
  } else if (run.status === 'running') {
    reached = 0
    state = 'running'
  }

  return steps.map((step, position) => {
    // Actions and notices wait for every other step, wherever they stand.
    const held = step.atEnd && position < reached && reached < steps.length

    const stepState: RunStepState = held
      ? 'not_started'
      : position < reached
        ? 'done'
        : position === reached
          ? state
          : 'not_started'

    const tail =
      stepState === 'waiting' && job
        ? t('features.pipelineRemote.kinds.waitingJob')
        : held && run.status === 'waiting'
          ? t('data.runSteps.atEnd')
          : NOTE[stepState]

    return {
      index: position + 1,
      name: step.name,
      label: humaniseStepName(step.name),
      kind: step.kind,
      state: stepState,
      note: tail ? `${step.kind} · ${tail}` : step.kind,
    }
  })
}

export function runNumbers(
  runs: Array<{ id: string; started_at: string }>,
): Map<string, number> {
  return new Map(
    [...runs]
      .sort((a, b) => a.started_at.localeCompare(b.started_at))
      .map((run, index) => [run.id, index + 1]),
  )
}
