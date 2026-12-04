import { createContext, useContext } from 'react'

export const RoomReadyContext = createContext(false)

export function useCollaborationRoomReady(): boolean {
  return useContext(RoomReadyContext)
}
