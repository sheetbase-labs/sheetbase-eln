import * as React from 'react'

import { CollabProvider, collabUrl } from '#/lib/collaboration/provider'
import { RoomProviderContext } from '#/lib/collaboration/room-hooks'
import { RoomReadyContext } from './room-ready'

export function CollaborationRoom({
  roomId,
  children,
}: {
  roomId: string | null
  children: React.ReactNode
}) {
  const [provider, setProvider] = React.useState<CollabProvider | null>(null)

  React.useEffect(() => {
    if (!roomId) return
    let joined: CollabProvider | null = null

    try {
      joined = new CollabProvider(collabUrl(roomId, window.location))
      setProvider(joined)
    } catch (error) {
      console.error('Collaboration room error', error)
    }

    return () => {
      joined?.destroy()
      setProvider(null)
    }
  }, [roomId])

  return (
    <RoomReadyContext.Provider value={provider !== null}>
      <RoomProviderContext.Provider value={provider}>
        {children}
      </RoomProviderContext.Provider>
    </RoomReadyContext.Provider>
  )
}
