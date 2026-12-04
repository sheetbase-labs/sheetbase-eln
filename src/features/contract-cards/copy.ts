import { cardCopy } from '#/lib/assistant-rpc-cards'

import { CONTRACT_CARDS } from './cards'

export const copy = {
  cards: cardCopy(CONTRACT_CARDS),
} as const
