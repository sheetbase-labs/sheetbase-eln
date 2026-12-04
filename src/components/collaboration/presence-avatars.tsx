import { AvatarStack } from '#/components/ui/avatar'
import { useOthers } from '#/lib/collaboration/room-hooks'

import { useCollaborationRoomReady } from './room-ready'

export interface PresenceStackPeer {
  connectionId?: number

  id?: string
  info?: { name?: string; avatar?: string }
}

export function PresenceStack({
  max = 4,
  className,
}: {
  max?: number
  className?: string
}) {
  const ready = useCollaborationRoomReady()

  if (!ready) return null

  return <PresenceStackInner max={max} className={className} />
}

function PresenceStackInner({
  max,
  className,
}: {
  max: number
  className?: string
}) {
  const others = useOthers()
  const peers: readonly PresenceStackPeer[] = others

  if (peers.length === 0) return null
  const countLabel = `${peers.length} here`

  return (
    <AvatarStack
      label={countLabel}
      max={max}
      className={className}
      people={peers.map((peer, index) => ({
        id: `peer-${peer.connectionId ?? index}`,
        name: peer.info?.name?.trim() || 'Someone',
        userId: peer.id,
      }))}
    />
  )
}
