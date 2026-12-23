import { defineAssistant } from '../define'
import { isLabSetupAction } from './cards'
import type { LabSetupAction, LabSetupProposeToolName } from './cards'

export const assistant = defineAssistant<
  LabSetupAction,
  LabSetupProposeToolName
>()({
  isAction: isLabSetupAction,
  async run(client, action) {
    const { runLabSetupAction } = await import('./cards-run')

    return runLabSetupAction(client, action)
  },
  cardWords: {
    'lab_setup.import': 'features.setupFile.cards.import',
    'lab_setup.submit': 'features.setupFile.cards.submit',
  },
})
