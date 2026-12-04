import { defineFeature } from '../define'
import { DATASET_CARDS } from './cards'

export const feature = defineFeature({
  name: 'dataset-cards',
  assistantProposeTools: DATASET_CARDS.map((card) => card.tool),
  assistantCardActions: Object.fromEntries(
    DATASET_CARDS.map((card) => [card.tool, card.does]),
  ),

  assistantCovers: Object.fromEntries(
    DATASET_CARDS.flatMap((card) =>
      card.covers.map((rpc) => [rpc, card.tool] as const),
    ).reverse(),
  ),
})
