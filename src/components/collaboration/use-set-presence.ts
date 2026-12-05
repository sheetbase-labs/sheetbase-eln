import * as React from 'react'

import { useUpdateMyPresence } from '#/lib/collaboration/room-hooks'
import type { ActiveObjectRef } from '#/lib/collaboration/types'

import { useCollaborationRoomReady } from './room-ready'

export interface SettablePresenceFields {
  activeObject?: ActiveObjectRef
  activeBlockId?: string | null
  activeFieldId?: string | null
  mode?: 'viewing' | 'editing'
}

const PRESENCE_DEFAULTS: SettablePresenceFields = {
  activeBlockId: null,
  activeFieldId: null,
  mode: 'viewing',
}

function presenceSyncKey(fields: SettablePresenceFields): string {
  return JSON.stringify([
    fields.activeObject ?? null,
    fields.activeBlockId ?? null,
    fields.activeFieldId ?? null,
    fields.mode ?? null,
  ])
}

export function useSetPresence(fields: SettablePresenceFields): void {
  const updateMyPresence = useUpdateMyPresence()
  const syncKey = presenceSyncKey(fields)
  const publish = React.useEffectEvent(() => updateMyPresence(fields))

  React.useEffect(() => {
    publish()
  }, [updateMyPresence, syncKey])

  React.useEffect(() => {
    return () => {
      updateMyPresence(PRESENCE_DEFAULTS)
    }
  }, [updateMyPresence])
}

export function PresenceSync(
  props: SettablePresenceFields,
): React.ReactElement | null {
  const ready = useCollaborationRoomReady()

  if (!ready) return null

  return React.createElement(PresenceSyncEffect, props)
}

function PresenceSyncEffect(props: SettablePresenceFields): null {
  useSetPresence(props)

  return null
}
