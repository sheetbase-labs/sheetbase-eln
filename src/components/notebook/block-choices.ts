import { createContext, useContext } from 'react'

import { BLOCK_PICKER_OPTIONS } from '#/lib/blocks/registry'
import type { BlockPickerOption } from '#/lib/blocks/registry'

export interface BlockChoices {
  options: readonly BlockPickerOption[]
  /** Blocks that plugins draw. */
  plugins: boolean
}

const EVERY_BLOCK: BlockChoices = {
  options: BLOCK_PICKER_OPTIONS,
  plugins: true,
}

const BlockChoicesContext = createContext<BlockChoices>(EVERY_BLOCK)

/** For a document that takes only some blocks, or has some of its own. */
export const BlockChoicesProvider = BlockChoicesContext.Provider

export function useBlockChoices(): BlockChoices {
  return useContext(BlockChoicesContext)
}
