'use client'

import { useQuery } from '@tanstack/react-query'

import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'
import type { OfflineEditScope, OfflineEditStore } from '#/lib/offline/store'
import { OfflineReplayRunner } from './offline-replay'
import type { OfflineReplayRunnerProps } from './offline-replay'
import { OfflineStatusBanner } from './offline-status'

export function NotebookOfflineSurfaces({
  store,
  scope,
  className,
  capabilitiesClassName,
  replayClassName,
  onReport,
}: {
  store: OfflineEditStore
  scope: OfflineEditScope
  className?: string
  capabilitiesClassName?: string
  replayClassName?: string
  onReport?: OfflineReplayRunnerProps['onReport']
}) {
  const general = useQuery({
    queryKey: [...workspaceGeneralQueryKey, 'offline-gate'],
    queryFn: () => fetchWorkspaceGeneral(),
    staleTime: Infinity,
  })

  const allowed = general.data?.offlineEditingAllowed !== false

  return (
    <>
      <OfflineStatusBanner
        className={className}
        capabilitiesClassName={capabilitiesClassName}
        offlineEditingAllowed={allowed}
      />
      {allowed ? (
        <OfflineReplayRunner
          store={store}
          scope={scope}
          className={replayClassName}
          onReport={onReport}
        />
      ) : null}
    </>
  )
}
