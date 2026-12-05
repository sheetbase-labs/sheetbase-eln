import type { Meta, StoryObj } from '@storybook/tanstack-react'
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
} from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { BoardScope } from '#/features/pipelines/board/board'
import { ActivityFeed } from '#/components/pipelines/activity/activity-feed'
import type { ActivityEvent } from '#/components/pipelines/activity/activity-events'
import { PublishButton } from '#/components/pipelines/activity/publish-button'
import { PublishRequestCard } from '#/components/pipelines/activity/publish-request-card'
import { VersionDiffView } from '#/components/pipelines/activity/version-diff-view'
import type { PublishApproval } from '#/components/pipelines/activity/use-publish-approval'
import type { ApprovalRequest } from '#/lib/approval-requests'
import type { PipelineDefinitionVersionWire } from '#/lib/pipelines/types'
import { screenRoutes } from './screen-stories'

const queryClient = new QueryClient()

const meta = {
  title: 'Pipelines/Publish approval',
  parameters: {
    tanstack: {
      router: {
        route: screenRoutes('/pipelines/$pipelineId/activity'),
        path: '/pipelines/$pipelineId/activity',
        params: { pipelineId: 'pl-1' },
      },
    },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={queryClient}>
        <BoardScope className="w-[820px] max-w-full">
          <Story />
        </BoardScope>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

function version(
  n: number,
  lifecycle: PipelineDefinitionVersionWire['lifecycle'],
  configuration: PipelineDefinitionVersionWire['configuration'],
): PipelineDefinitionVersionWire {
  return {
    id: `v-${n}`,
    definition_id: 'pl-1',
    workspace_id: 'ws-1',
    version: n,
    lifecycle,
    configuration_format_version: 2,
    configuration,
    revision: 1,
    created_at: '2026-11-10T09:00:00Z',
    updated_at: '2026-11-10T09:00:00Z',
    created_by_user_id: 'u-1',
    published_at: lifecycle === 'published' ? '2026-11-09T09:00:00Z' : null,
    published_by_user_id: null,
    retired_at: null,
    retired_by_user_id: null,
  }
}

const published = version(1, 'published', {
  steps: [{ name: 'normalise', statement: 'select 1' }],
})

const draft = version(2, 'draft', {
  steps: [
    { name: 'normalise', statement: 'select 1' },
    { name: 'flag', statement: 'select 2' },
  ],
})

const request: ApprovalRequest = {
  id: 'ar-1',
  workspace_id: 'ws-1',
  object_kind: 'pipeline_definition_version',
  object_id: 'v-2',
  object_revision: 1,
  required_approver_roles: ['admin', 'owner'],
  required_approvals: 1,
  require_independence: true,
  state: 'pending',
  reason: 'Adds the outlier flag step',
  decision_reason: null,
  approved_by_user_ids: [],
  submitted_by_user_id: 'u-1',
  submitted_at: '2026-11-10T10:00:00Z',
  decided_by_user_id: null,
  decided_at: null,
  created_at: '2026-11-10T10:00:00Z',
  updated_at: '2026-11-10T10:00:00Z',
}

function ApprovalScope({
  seen,
  children,
}: {
  seen: Pick<PublishApproval, 'pending' | 'canDecide' | 'canWithdraw'>
  children: (approval: PublishApproval) => ReactNode
}) {
  const ask = useMutation({
    mutationFn: async (_input: { versionId?: string; reason: string }) =>
      request,
  })

  const withdraw = useMutation({
    mutationFn: async (_reason: string) => request,
  })

  const approve = useMutation({
    mutationFn: async (_reason: string) => request,
  })

  const returnForChanges = useMutation({
    mutationFn: async (_reason: string) => request,
  })

  return children({
    requests: seen.pending ? [seen.pending] : [],
    decisions: [],
    pending: seen.pending,
    latest: seen.pending,
    loading: false,
    canDecide: seen.canDecide,
    canWithdraw: seen.canWithdraw,
    ask,
    withdraw,
    approve,
    returnForChanges,
    busy: false,
  })
}

const who = (id: string | null | undefined) =>
  id === 'u-2' ? 'Priya Shah' : 'Gareth'

export const ButtonReady: Story = {
  render: () => (
    <ApprovalScope
      seen={{ pending: null, canDecide: false, canWithdraw: false }}
    >
      {(approval) => (
        <PublishButton
          pipelineId="pl-1"
          version={draft.version}
          draftId={draft.id}
          versions={[published, draft]}
          approval={approval}
        />
      )}
    </ApprovalScope>
  ),
}

export const ButtonWaiting: Story = {
  render: () => (
    <ApprovalScope
      seen={{ pending: request, canDecide: false, canWithdraw: true }}
    >
      {(approval) => (
        <PublishButton
          pipelineId="pl-1"
          version={draft.version}
          draftId={draft.id}
          versions={[published, draft]}
          approval={approval}
        />
      )}
    </ApprovalScope>
  ),
}

export const ButtonReview: Story = {
  render: () => (
    <ApprovalScope
      seen={{ pending: request, canDecide: true, canWithdraw: false }}
    >
      {(approval) => (
        <PublishButton
          pipelineId="pl-1"
          version={draft.version}
          draftId={draft.id}
          versions={[published, draft]}
          approval={approval}
        />
      )}
    </ApprovalScope>
  ),
}

export const RequestForApprover: Story = {
  render: () => (
    <ApprovalScope
      seen={{ pending: request, canDecide: true, canWithdraw: false }}
    >
      {(approval) => (
        <PublishRequestCard
          versions={[published, draft]}
          actorLabel={who}
          approval={approval}
        />
      )}
    </ApprovalScope>
  ),
}

export const Diff: Story = {
  render: () => <VersionDiffView draft={draft} published={published} />,
}

const events: ActivityEvent[] = [
  {
    id: 'e3',
    kind: 'requested',
    at: '2026-11-10T10:00:00Z',
    version: 2,
    actorId: 'u-1',
    note: 'Adds the outlier flag step',
  },
  {
    id: 'e2',
    kind: 'published',
    at: '2026-11-09T09:00:00Z',
    version: 1,
    actorId: 'u-2',
    note: null,
  },
  {
    id: 'e1',
    kind: 'created',
    at: '2026-11-08T09:00:00Z',
    version: 1,
    actorId: 'u-1',
    note: null,
  },
]

export const Feed: Story = {
  render: () => <ActivityFeed events={events} actorLabel={who} />,
}
