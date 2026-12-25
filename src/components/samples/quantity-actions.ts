import { createContext, useContext } from 'react'

export interface SampleActions {
  openWithdraw: () => void
  openReserve: () => void
  openAliquot: () => void
  openMove: () => void

  canWithdraw: boolean

  /** Not disposed or archived, so there is still something to do with it. */
  live: boolean
}

export const SampleActionsContext = createContext<SampleActions | null>(null)

export function useSampleActions(): SampleActions | null {
  return useContext(SampleActionsContext)
}
