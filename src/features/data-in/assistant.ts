import { defineAssistant } from '../define'
import { isDataInAction } from './cards'
import type { DataInAction, DataInProposeToolName } from './cards'

export const assistant = defineAssistant<DataInAction, DataInProposeToolName>()(
  {
    isAction: isDataInAction,
    async run(client, action) {
      const { runDataInAction } = await import('./cards-run')

      return runDataInAction(client, action)
    },
    cardWords: {
      'sheet.open_dataset': 'features.dataIn.cards.openDataset',
    },
  },
)
