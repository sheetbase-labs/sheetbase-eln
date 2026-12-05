import { defineFeature } from '../define'
import { SHEET_CARDS } from './cards'

export const feature = defineFeature({
  name: 'sheet-cards',
  assistantProposeTools: SHEET_CARDS.map((card) => card.tool),
  assistantCardActions: Object.fromEntries(
    SHEET_CARDS.map((card) => [card.tool, card.does]),
  ),
  assistantCovers: Object.fromEntries(
    SHEET_CARDS.flatMap((card) => card.covers.map((rpc) => [rpc, card.tool])),
  ),
})
