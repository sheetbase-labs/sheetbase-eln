import { QueryClientProvider } from '@tanstack/react-query'
import type { Meta, StoryObj } from '@storybook/tanstack-react'

import { ModelApprovalPanel } from '#/components/models/model-approval-panel'
import type { ModelApprovalPanelProps } from '#/components/models/model-approval-panel'
import { approvalActorIds } from '#/components/models/model-approval'
import type { ApprovalDecision } from '#/components/models/model-approval'
import type { ApprovalRequest } from '#/lib/approval-requests'
import { RECORD_MODEL_VERSION_KIND } from '#/lib/record-model-versions'
import { screenQueryClient, stubDataClient } from './screen-stories'
import type { ReadSeed } from './screen-stories'

const VERSION_ID = '00000000-0000-4000-8000-0000000000b4'
const WORKSPACE_ID = '90000000-0000-4000-8000-000000000001'
const REQUEST_ID = '00000000-0000-4000-8000-0000000000c1'

const ADA = { id: 'usr_01h3c9k2m4n5p6q7', name: 'Ada Scientist' }
const GRACE = { id: 'usr_01h9x7w2q3e4r5t6', name: 'Grace Owner' }
const QA = { id: 'usr_01h7b4n8s2v6z3x9', name: 'Priya Reviewer' }

const DRAFT = {
  id: VERSION_ID,
  version: 4,
  revision: 1,
  lifecycle: 'draft',
}

const PUBLISHED = {
  id: '00000000-0000-4000-8000-0000000000b3',
  version: 3,
  revision: 2,
  lifecycle: 'published',
}

function request(overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    id: REQUEST_ID,
    workspace_id: WORKSPACE_ID,
    object_kind: RECORD_MODEL_VERSION_KIND,
    object_id: VERSION_ID,
    object_revision: 1,
    required_approver_roles: ['owner', 'reviewer'],
    required_approvals: 2,
    require_independence: true,
    state: 'pending',
    reason: 'Viability becomes a release reading',
    decision_reason: null,
    approved_by_user_ids: [],
    submitted_by_user_id: ADA.id,
    submitted_at: '2026-09-24T08:10:00.000Z',
    decided_by_user_id: null,
    decided_at: null,
    created_at: '2026-09-24T08:10:00.000Z',
    updated_at: '2026-09-24T08:10:00.000Z',
    ...overrides,
  }
}

function decision(overrides: Partial<ApprovalDecision> = {}): ApprovalDecision {
  return {
    id: '00000000-0000-4000-8000-0000000000d1',
    request_id: REQUEST_ID,
    workspace_id: WORKSPACE_ID,
    user_id: GRACE.id,
    role: 'owner',
    decision: 'approved',
    reason: 'The range matches the development report.',
    created_at: '2026-09-24T09:05:00.000Z',
    ...overrides,
  }
}

const pendingRequest = request()

const returnedRequest = request({
  state: 'returned',
  approved_by_user_ids: [GRACE.id],
  decided_by_user_id: QA.id,
  decided_at: '2026-09-24T11:30:00.000Z',
  decision_reason: 'Document the range in the development report first.',
})

const returnedDecisions = [
  decision(),
  decision({
    id: '00000000-0000-4000-8000-0000000000d2',
    user_id: QA.id,
    role: 'reviewer',
    decision: 'returned',
    reason: 'Document the range in the development report first.',
    created_at: '2026-09-24T11:30:00.000Z',
  }),
]

const withdrawnRequest = request({
  state: 'withdrawn',
  decided_by_user_id: ADA.id,
  decided_at: '2026-09-24T10:15:00.000Z',
})

const approvedRequest = request({
  state: 'approved',
  approved_by_user_ids: [GRACE.id, QA.id],
  decided_by_user_id: GRACE.id,
  decided_at: '2026-09-24T11:05:00.000Z',
  decision_reason: 'Cleared for release testing.',
})

const approvedStaleRequest = request({ ...approvedRequest, object_revision: 0 })

function namesSeed(requests: ApprovalRequest[], decisions: ApprovalDecision[]) {
  return {
    key: ['user-names', approvalActorIds(requests, decisions)],
    value: { [ADA.id]: ADA.name, [GRACE.id]: GRACE.name, [QA.id]: QA.name },
  }
}

function provider(seeds: ReadSeed[] = []) {
  const client = screenQueryClient({ data: seeds })

  return (Story: () => React.ReactNode) => (
    <QueryClientProvider client={client}>
      <div className="w-[900px] max-w-full">
        <Story />
      </div>
    </QueryClientProvider>
  )
}

const transport = stubDataClient()

function Panel({
  requests = [],
  decisions = [],
  role = 'steward',
  user = ADA,
  version = DRAFT,
  ...rest
}: Partial<ModelApprovalPanelProps>) {
  return (
    <ModelApprovalPanel
      version={version}
      publishedVersion={3}
      requests={requests}
      decisions={decisions}
      role={role}
      user={user}
      workspaceId={WORKSPACE_ID}
      objectKind={RECORD_MODEL_VERSION_KIND}
      client={transport}
      submitToken={rest.submitToken}
    />
  )
}

const meta = {
  title: 'Models/Approval panel',
  decorators: [provider()],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const NotSubmitted: Story = {
  render: () => <Panel />,
}

export const PendingApprover: Story = {
  decorators: [provider([namesSeed([pendingRequest], [])])],
  render: () => <Panel requests={[pendingRequest]} role="owner" user={GRACE} />,
}

export const PendingSubmitter: Story = {
  decorators: [provider([namesSeed([pendingRequest], [])])],
  render: () => <Panel requests={[pendingRequest]} />,
}

export const PendingUnrelated: Story = {
  decorators: [provider([namesSeed([pendingRequest], [])])],
  render: () => (
    <Panel
      requests={[pendingRequest]}
      role="scientist"
      user={{ id: 'usr_01h6k2p9d4w7x1y8', name: 'Sam Scientist' }}
    />
  ),
}

export const Returned: Story = {
  decorators: [provider([namesSeed([returnedRequest], returnedDecisions)])],
  render: () => (
    <Panel
      requests={[returnedRequest]}
      decisions={returnedDecisions}
      role="owner"
      user={GRACE}
    />
  ),
}

export const Withdrawn: Story = {
  decorators: [provider([namesSeed([withdrawnRequest], [])])],
  render: () => <Panel requests={[withdrawnRequest]} />,
}

export const Approved: Story = {
  decorators: [provider([namesSeed([approvedRequest], [])])],
  render: () => (
    <Panel requests={[approvedRequest]} role="owner" user={GRACE} />
  ),
}

export const ApprovalOutOfDate: Story = {
  decorators: [provider([namesSeed([approvedStaleRequest], [])])],
  render: () => (
    <Panel requests={[approvedStaleRequest]} role="owner" user={GRACE} />
  ),
}

export const PublishedWithoutRequest: Story = {
  render: () => <Panel version={PUBLISHED} role="owner" user={GRACE} />,
}

export const SubmitDialogOpened: Story = {
  render: () => <Panel submitToken={1} />,
}
