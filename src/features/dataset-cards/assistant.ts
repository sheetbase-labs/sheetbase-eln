import { cardWordKeys } from '#/lib/assistant-rpc-cards'

import { defineAssistant } from '../define'
import { DATASET_CARDS, isDatasetCardsAction } from './cards'
import type { DatasetCardsAction, DatasetCardsProposeToolName } from './cards'

export const assistant = defineAssistant<
  DatasetCardsAction,
  DatasetCardsProposeToolName
>()({
  isAction: isDatasetCardsAction,
  async run(client, action) {
    const { runDatasetCardsAction } = await import('./cards-run')

    return runDatasetCardsAction(client, action)
  },
  cardWords: cardWordKeys('datasetCards', DATASET_CARDS),
})
