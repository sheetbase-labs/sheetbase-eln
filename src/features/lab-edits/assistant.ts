import { defineAssistant } from '../define'
import { isLabEditsAction } from './cards'
import type { LabEditsAction, LabEditsProposeToolName } from './cards'

const words = (key: string) => `features.labEdits.cards.${key}`

export const assistant = defineAssistant<
  LabEditsAction,
  LabEditsProposeToolName
>()({
  isAction: isLabEditsAction,
  async run(client, action) {
    const { runLabEditsAction } = await import('./cards-run')

    return runLabEditsAction(client, action)
  },
  cardWords: {
    'instrument.update': words('save'),
    'resource.update': words('save'),
    'resource.archive': words('archive'),
    'recurring.update': words('save'),
  },
})
