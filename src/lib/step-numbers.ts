import * as React from 'react'

const StepNumbersContext = React.createContext<ReadonlyMap<string, number>>(
  new Map(),
)

export const StepNumbersProvider = StepNumbersContext.Provider

export function useStepNumber(
  blockId: string | undefined,
  written: number | null | undefined,
): number | null {
  const numbers = React.useContext(StepNumbersContext)
  const shown = blockId ? numbers.get(blockId) : undefined

  return shown ?? written ?? null
}
