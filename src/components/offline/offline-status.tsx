'use client'

import * as React from 'react'

import {
  useLiveCoordinator,
  useLiveStatus,
} from '#/components/live/live-event-provider'
import { OfflineBanner, OfflineCapabilitiesNote } from './offline-banner'
import { isConnectionDown } from './offline-edit-model'
import { useLastSyncedAt, useOfflineEdits } from './offline-edits'
import { useSessionExpired } from '#/lib/session-expiry'
import { UnsyncedChangesList } from './unsynced-changes'

export interface OfflineStatusBannerProps {
  className?: string
  capabilitiesClassName?: string

  offlineEditingAllowed?: boolean
}

const subscribeToClient = () => () => undefined
const clientSnapshot = () => true
const serverSnapshot = () => false

export function OfflineStatusBanner({
  className,
  capabilitiesClassName,
  offlineEditingAllowed = true,
}: OfflineStatusBannerProps) {
  const status = useLiveStatus()
  const coordinator = useLiveCoordinator()
  const lastSyncedAt = useLastSyncedAt(status)
  const { unsyncedCount, refresh } = useOfflineEdits()

  const mounted = React.useSyncExternalStore(
    subscribeToClient,
    clientSnapshot,
    serverSnapshot,
  )

  const [retrying, setRetrying] = React.useState(false)

  const sessionExpired =
    useSessionExpired() || status.lastResetReason === 'session_expired'

  const offline = isConnectionDown(status.status) && !sessionExpired

  React.useEffect(() => {
    if (status.status === 'live') refresh()
  }, [status.status, refresh])

  React.useEffect(() => {
    if (!isConnectionDown(status.status)) setRetrying(false)
  }, [status.status])

  if (!mounted || !offline) return null

  return (
    <>
      <OfflineBanner
        offline
        lastSyncedAt={lastSyncedAt}
        unsyncedCount={unsyncedCount}
        offlineEditingAllowed={offlineEditingAllowed}
        retrying={retrying}
        onRetry={() => {
          setRetrying(true)
          coordinator?.reconnect()
        }}
        className={className}
      />
      {offlineEditingAllowed ? (
        <OfflineCapabilitiesNote className={capabilitiesClassName} />
      ) : null}
    </>
  )
}

export function UnsyncedChangesSection({ className }: { className?: string }) {
  const { edits, loading } = useOfflineEdits()

  if (loading || edits.length === 0) return null

  return <UnsyncedChangesList edits={edits} className={className} />
}
