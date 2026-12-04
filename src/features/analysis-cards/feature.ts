import { defineFeature } from '../define'
import { ANALYSIS_CARDS } from './cards'

export const feature = defineFeature({
  name: 'analysis-cards',
  assistantProposeTools: ANALYSIS_CARDS.map((card) => card.tool),
  assistantCardActions: Object.fromEntries(
    ANALYSIS_CARDS.map((card) => [card.tool, card.does]),
  ),
  assistantCovers: Object.fromEntries(
    ANALYSIS_CARDS.flatMap((card) =>
      card.covers.map((rpc) => [rpc, card.tool]),
    ),
  ),
})
