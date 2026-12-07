import { isProjectPlansAction } from './cards'
import type { ProjectPlansAction, ProjectPlansProposeToolName } from './cards'
import { defineAssistant } from '../define'

const words = (key: string) => `features.projectPlans.cards.${key}`

export const assistant = defineAssistant<
  ProjectPlansAction,
  ProjectPlansProposeToolName
>()({
  isAction: isProjectPlansAction,
  async run(client, action) {
    const { runProjectPlansAction } = await import('./cards-run')

    return runProjectPlansAction(client, action)
  },
  cardWords: {
    'phase.update': words('updatePhase'),
    'phase.reorder': words('reorderPhases'),
    'phase.delete': words('deletePhase'),
    'milestone_template.create': words('createTemplate'),
    'milestone_template.update': words('updateTemplate'),
    'milestone_template.delete': words('deleteTemplate'),
    'milestone_template.save_plan': words('savePlan'),
    'milestone_template.apply': words('applyTemplate'),
  },
})
