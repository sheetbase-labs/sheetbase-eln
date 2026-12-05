import { cardCopy } from '#/lib/assistant-rpc-cards'

import { ANALYSIS_CARDS } from './cards'

export const copy = {
  cards: cardCopy(ANALYSIS_CARDS),
} as const
