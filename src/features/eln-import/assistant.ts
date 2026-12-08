import { defineAssistant } from '../define'
import { isElnImportAction } from './cards'
import type { ElnImportAction, ElnImportProposeToolName } from './cards'

export const assistant = defineAssistant<
  ElnImportAction,
  ElnImportProposeToolName
>()({
  isAction: isElnImportAction,
  async run(client, action) {
    const { runElnImportAction } = await import('./cards-run')

    return runElnImportAction(client, action)
  },
  cardWords: { 'eln.import': 'features.elnImport.cards.import' },
})
