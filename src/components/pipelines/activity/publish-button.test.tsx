// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UseMutationResult } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import type { ApprovalRequest } from '#/lib/approval-requests'
import { pipelineVersion, renderPipeline } from '../test-support'
import { PublishButton } from './publish-button'
import type { PublishApproval } from './use-publish-approval'

type Seen = Pick<PublishApproval, 'canDecide' | 'busy'> & {
  pending: { object_id: string } | null
}

function idleMutation<TData, TVariables>(): UseMutationResult<
  TData,
  Error,
  TVariables,
  unknown
> {
  return {
    context: undefined,
    data: undefined,
    variables: undefined,
    error: null,
    failureCount: 0,
    failureReason: null,
    isPaused: false,
    isError: false,
    isIdle: true,
    isPending: false,
    isSuccess: false,
    status: 'idle',
    submittedAt: 0,
    mutate: () => {},
    mutateAsync: async () => {
      throw new Error('Mutation is not used in this test.')
    },
    reset: () => {},
  }
}

function pendingRequest(objectId: string): ApprovalRequest {
  return {
    id: 'request-1',
    workspace_id: 'ws-1',
    object_kind: 'pipeline_definition_version',
    object_id: objectId,
    object_revision: 1,
    required_approver_roles: ['owner'],
    required_approvals: 1,
    require_independence: false,
    state: 'pending',
    reason: null,
    decision_reason: null,
    approved_by_user_ids: [],
    submitted_by_user_id: null,
    submitted_at: '2026-10-01T00:00:00.000Z',
    decided_by_user_id: null,
    decided_at: null,
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: '2026-10-01T00:00:00.000Z',
  }
}

function approval(seen: Partial<Seen> = {}): PublishApproval {
  const request = seen.pending ? pendingRequest(seen.pending.object_id) : null

  return {
    requests: request ? [request] : [],
    decisions: [],
    pending: request,
    latest: request,
    loading: false,
    canDecide: seen.canDecide ?? false,
    canWithdraw: false,
    ask: idleMutation<
      ApprovalRequest,
      { versionId?: string; reason: string }
    >(),
    withdraw: idleMutation<ApprovalRequest, string>(),
    approve: idleMutation<ApprovalRequest, string>(),
    returnForChanges: idleMutation<ApprovalRequest, string>(),
    busy: seen.busy ?? false,
  }
}

describe('PublishButton', () => {
  const draft = pipelineVersion()

  it('asks for a reason before requesting approval', async () => {
    renderPipeline(
      <PublishButton
        pipelineId="p-1"
        version={draft.version}
        draftId={draft.id}
        versions={[draft]}
        approval={approval()}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /Publish v2/ }))
    expect(await screen.findByText('Publish v2?')).toBeTruthy()
  })

  it('says it is waiting while a request is pending', () => {
    renderPipeline(
      <PublishButton
        pipelineId="p-1"
        version={draft.version}
        draftId={draft.id}
        versions={[draft]}
        approval={approval({ pending: { object_id: draft.id } })}
      />,
    )
    const waiting = screen.getByRole('button', { name: 'Waiting for approval' })
    expect(waiting.hasAttribute('disabled')).toBe(true)
  })
})
