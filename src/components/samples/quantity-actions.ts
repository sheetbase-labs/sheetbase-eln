import { createContext, useContext } from 'react'

export interface SampleActions {
  openWithdraw: () => void
  openReserve: () => void

  canWithdraw: boolean
}

export const SampleActionsContext = createContext<SampleActions | null>(null)

export function useSampleActions(): SampleActions | null {
  return useContext(SampleActionsContext)
}
