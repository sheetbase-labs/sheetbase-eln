import { z } from 'zod'

export const PLAN_TOOL = 'sheetbase.plan.propose'

export const PLAN_PROPOSE_TOOL_NAMES = [PLAN_TOOL] as const

export type PlanProposeToolName = (typeof PLAN_PROPOSE_TOOL_NAMES)[number]

export const PLAN_PAUSE_DESTRUCTIVE = 'plan_pause_destructive'
export const PLAN_RUN_ALL = 'plan_run_all'

export const MIN_PLAN_STEPS = 2
export const MAX_PLAN_STEPS = 12

const PERSONAL_STEP = /\.(decide|approve|sign|record_trained|acknowledge)$/

const DESTRUCTIVE_STEP =
  /\.(delete[a-z_]*|dispose|cancel|retire|remove|revoke|archive|discard[a-z_]*|quarantine|suspend|withdraw|unshare_record|reservation_cancel|out_of_service|apply|end|leave|release|reject|unassign_training|disable)$/

export function isPersonalStep(tool: string): boolean {
  return PERSONAL_STEP.test(tool)
}

export function isDestructiveStep(tool: string): boolean {
  return DESTRUCTIVE_STEP.test(tool)
}

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

export const planStepSchema = z.strictObject({
  title: title.describe('What this step does, in a few words.'),
  tool: z
    .string()
    .min(1)
    .max(120)
    .describe('The card tool this step would have used on its own.'),
  arguments: z
    .record(z.string(), z.unknown())
    .describe(
      'That tool’s arguments, written exactly as for a card of its own. Name anything an earlier step makes by the name or title that step gives it.',
    ),
})

export const proposePlanSchema = z.strictObject({
  title,
  summary,
  steps: z
    .array(planStepSchema)
    .min(MIN_PLAN_STEPS)
    .max(MAX_PLAN_STEPS)
    .describe(
      'The steps in the order they must happen. Make what other steps depend on first, such as the experiment, then what goes into it.',
    ),
})

export type PlanStepInput = z.infer<typeof planStepSchema>

export interface PlanStep {
  key: string
  title: string
  tool: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- A step's arguments belong to the tool it names; the server decodes them when its turn comes.
  arguments: Record<string, unknown>

  destructive: boolean
}

export type PlanAction = {
  kind: 'plan.run'
  workspaceId: string
  steps: PlanStep[]

  pauseDestructive: boolean

  runAllAllowed: boolean
}

export type PlanActionKind = PlanAction['kind']

export function isPlanAction(action: { kind: string }): action is PlanAction {
  return action.kind === 'plan.run'
}

export type PlanStepPhase =
  'waiting' | 'running' | 'done' | 'paused' | 'failed' | 'skipped'

export interface PlanStepState {
  phase: PlanStepPhase

  message?: string

  openHref?: string

  note?: string
}

export type PlanStepResult =
  | { ok: true; openHref?: string; note?: string }
  | { ok: false; message: string }

export type PlanOutcome =
  | { status: 'done' }
  | { status: 'paused'; at: number }
  | { status: 'failed'; at: number }

export async function runPlan(input: {
  steps: readonly PlanStep[]
  from: number

  approved?: number
  pauseDestructive: boolean
  runAll: boolean
  execute: (step: PlanStep, index: number) => Promise<PlanStepResult>
  onUpdate: (index: number, state: PlanStepState) => void
}): Promise<PlanOutcome> {
  for (let index = input.from; index < input.steps.length; index++) {
    const step = input.steps[index]

    if (
      step.destructive &&
      input.pauseDestructive &&
      !input.runAll &&
      index !== input.approved
    ) {
      input.onUpdate(index, { phase: 'paused' })

      return { status: 'paused', at: index }
    }

    input.onUpdate(index, { phase: 'running' })
    let result: PlanStepResult

    try {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each step may name what the one before made, so they run one after another.
      result = await input.execute(step, index)
    } catch (error) {
      result = {
        ok: false,
        message: error instanceof Error ? error.message : 'It did not work.',
      }
    }

    if (!result.ok) {
      input.onUpdate(index, { phase: 'failed', message: result.message })

      for (let rest = index + 1; rest < input.steps.length; rest++) {
        input.onUpdate(rest, { phase: 'skipped' })
      }

      return { status: 'failed', at: index }
    }

    input.onUpdate(index, {
      phase: 'done',
      openHref: result.openHref,
      note: result.note,
    })
  }

  return { status: 'done' }
}
