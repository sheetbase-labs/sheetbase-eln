import { defineAssistant } from '../define'
import { isDataCheckAction } from './cards'
import type { DataCheckAction, DataCheckProposeToolName } from './cards'

const words = (key: string) => `features.dataCheck.cards.${key}`

export const assistant = defineAssistant<
  DataCheckAction,
  DataCheckProposeToolName
>()({
  isAction: isDataCheckAction,
  async run(client, action) {
    const { runDataCheckAction } = await import('./cards-run')

    return runDataCheckAction(client, action)
  },
  cardWords: {
    'data_check.fix': words('fix'),
    'data_check.undo': words('undo'),
    'data_check.dismiss': words('dismiss'),
    'data_check.restore': words('restore'),
  },
})
