import { cardCopy } from '#/lib/assistant-rpc-cards'

import { DATASET_CARDS } from './cards'

export const copy = {
  cards: cardCopy(DATASET_CARDS),
} as const
