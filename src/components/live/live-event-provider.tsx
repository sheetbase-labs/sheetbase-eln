// @vitest-environment jsdom
'use client'

import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { createLiveEventCoordinator } from '#/lib/live-events'
import type {
  LiveCoordinator,
  LiveStatus,
  EventSourceLike,
} from '#/lib/live-events'
import { getOrCreateClientId } from '#/lib/client-identity'
import { useDevFlag } from '#/lib/dev-flags'

const LiveEventContext = React.createContext<LiveCoordinator | null>(null)

function nativeEventSource(url: string): EventSourceLike {
  const es = new EventSource(url)

  return {
    readyState: es.readyState,
    onopen: null,
    onerror: null,
    addEventListener(type, listener) {
      es.addEventListener(type, (event) => {
        const data =
          event instanceof MessageEvent
            ? z.string().safeParse(event.data)
            : null

        listener({ type, data: data?.success ? data.data : '' })
      })
    },
    close: () => es.close(),
  }
}

export function LiveEventProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const coordinatorRef = React.useRef<LiveCoordinator | null>(null)

  if (coordinatorRef.current === null) {
    coordinatorRef.current = createLiveEventCoordinator({
      queryClient,
      eventSourceFactory: nativeEventSource,
      getClientId: () => getOrCreateClientId(),
    })
  }

  const streaming = useDevFlag('liveUpdates')
  React.useEffect(() => {
    const coord = coordinatorRef.current

    if (!coord || !streaming) return
    coord.connect()

    return () => {
      coord.disconnect()
    }
  }, [streaming])

  return (
    <LiveEventContext.Provider value={coordinatorRef.current}>
      {children}
    </LiveEventContext.Provider>
  )
}

export function useLiveCoordinator(): LiveCoordinator | null {
  return React.useContext(LiveEventContext)
}

export function useLiveStatus(): LiveStatus {
  const coord = useLiveCoordinator()

  const [status, setStatus] = React.useState<LiveStatus>(
    () =>
      coord?.getStatus() ?? {
        status: 'offline',
        lastAppliedSeq: 0,
        workspaceId: null,
        lastResetReason: null,
      },
  )

  React.useEffect(() => {
    if (!coord) return
    setStatus(coord.getStatus())

    return coord.subscribe(setStatus)
  }, [coord])

  return status
}
