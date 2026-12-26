import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useMemo } from 'react'

import { ListLoadError } from '#/components/ui/list-load-error'
import { t } from '#/copy'
import { Section } from '#/components/ui/layout'
import { EmptyState } from '#/components/ui/empty-state'
import { BoardScope } from '#/features/pipelines/board/board'
import { usePipelineVersions } from '#/components/pipelines/pipelines-data'
import { ActivityFeed } from '#/components/pipelines/activity/activity-feed'
import {
  activityActorIds,
  buildActivity,
} from '#/components/pipelines/activity/activity-events'
import { PublishRequestCard } from '#/components/pipelines/activity/publish-request-card'
import { HistorySection } from '#/components/pipelines/history/history-section'
import { hasCapability } from '#/lib/capability'
import { usePublishApproval } from '#/components/pipelines/activity/use-publish-approval'
import { useDisplayTimeZone } from '#/lib/display-time-zone'
import { useUserNames } from '#/lib/user-names'

export const Route = createFileRoute('/pipelines/$pipelineId/activity')({
  component: PipelineActivity,
})

function PipelineActivity() {
  useDisplayTimeZone()
  const { pipelineId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const versions = usePipelineVersions(pipelineId)
  const list = useMemo(() => versions.data ?? [], [versions.data])

  const approval = usePublishApproval(list, {
    workspaceId: context.workspace?.id ?? '',
    role: context.workspace?.role,
    userId: context.user.id,
  })

  const events = useMemo(
    () => buildActivity(list, approval.requests, approval.decisions),
    [list, approval.requests, approval.decisions],
  )

  const { userLabel } = useUserNames(activityActorIds(events), {
    id: context.user.id,
    name: context.user.name,
  })

  const actorLabel = useCallback(
    (id: string | null | undefined) =>
      id ? userLabel(id) : t('features.pipelineApprovals.activity.someone'),
    [userLabel],
  )

  if (versions.isError)
    return (
      <div className="px-4 py-4 md:px-6">
        <ListLoadError
          error={versions.error}
          list="pipeline activity"
          onRetry={() => void versions.refetch()}
        />
      </div>
    )

  return (
    <BoardScope className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-4 md:px-6">
      <PublishRequestCard
        versions={list}
        approval={approval}
        actorLabel={actorLabel}
      />
      <Section
        title={t('features.pipelineApprovals.activity.changes')}
        count={events.length || undefined}
      >
        {events.length === 0 && !versions.isLoading ? (
          <EmptyState
            title={t('features.pipelineApprovals.activity.empty')}
            className="py-4"
          />
        ) : (
          <ActivityFeed events={events} actorLabel={actorLabel} />
        )}
      </Section>
      <HistorySection
        pipelineId={pipelineId}
        workspaceId={context.workspace?.id ?? ''}
        canManage={hasCapability(context.workspace?.role, 'pipelines.manage')}
      />
    </BoardScope>
  )
}
