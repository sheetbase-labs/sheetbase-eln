import { defineFeature } from '../define'
import { CONTRACT_CARDS } from './cards'

export const feature = defineFeature({
  name: 'contract-cards',
  assistantProposeTools: CONTRACT_CARDS.map((card) => card.tool),
  assistantCardActions: Object.fromEntries(
    CONTRACT_CARDS.map((card) => [card.tool, card.does]),
  ),
  assistantCovers: Object.fromEntries(
    CONTRACT_CARDS.flatMap((card) =>
      card.covers.map((rpc) => [rpc, card.tool]),
    ),
  ),
})
