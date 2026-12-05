import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import type { AssistantProposal } from '#/lib/assistant-proposals'

import type { PlanArguments } from './plan'

export const buildStepSchema = z.strictObject({
  workspaceId: z.string().uuid(),
  tool: z.string().min(1).max(120),
  arguments: z.record(z.string(), z.json()),
})

export type PlanStepAnswer =
  { ok: true; proposal: string } | { ok: false; message: string }

export type PlanStepBuild =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

export const buildPlanStepFn = createServerFn({ method: 'POST' })
  .validator((input: z.input<typeof buildStepSchema>) =>
    buildStepSchema.parse(input),
  )
  .handler(async ({ data }): Promise<PlanStepAnswer> => {
    const { buildPlanStepAnswer } = await import('./step.server')

    return buildPlanStepAnswer(data)
  })

export async function buildPlanStep(input: {
  workspaceId: string
  tool: string

  arguments: PlanArguments
}): Promise<PlanStepBuild> {
  const answer = await buildPlanStepFn({ data: input })

  if (!answer.ok) return answer

  // SAFETY: the text is the JSON of a card this same server built a moment ago, and cards are plain data.
  const proposal: AssistantProposal = JSON.parse(answer.proposal)

  return { ok: true, proposal }
}
