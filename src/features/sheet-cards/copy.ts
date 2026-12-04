import { cardCopy } from '#/lib/assistant-rpc-cards'

import { SHEET_CARDS } from './cards'

export const copy = {
  cards: cardCopy(SHEET_CARDS),
} as const
