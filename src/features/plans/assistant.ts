import { defineAssistant } from '../define'
import { isPlanAction } from './plan'
import type { PlanAction, PlanProposeToolName } from './plan'

export const assistant = defineAssistant<PlanAction, PlanProposeToolName>()({
  isAction: isPlanAction,
  async run(client, action) {
    const { runPlanSteps } = await import('./run')

    return runPlanSteps(client, action)
  },
  cardWords: {
    'plan.run': 'features.plans.cards.runPlan',
  },
})
