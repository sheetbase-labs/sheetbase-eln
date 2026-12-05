import {
  cleanup,
  act,
  fireEvent,
  render as renderRaw,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { choose } from '../../../tests/unit/picker'

import { DataClientError } from '#/lib/data-client'
import { commentsQueryKeys } from '#/lib/comments-data'
import type { CommentWire } from '#/lib/comments-data'
import { newDraft } from '#/lib/review-comment-drafts'
import { CommentPanel } from '#/components/comments'
import { deriveReviewActionPermission } from '#/lib/review-workspace'
import type {
  ReviewDecisionInput,
  ReviewDecisionKind,
} from '#/lib/review-workspace'
import type { ReviewSubmissionWire } from '#/lib/reviews'
import type { ReviewCheckResultWire } from '#/lib/review-checks'
import { reviewsDataClient } from '#/lib/reviews'
import { sign002DataClient } from '#/lib/sign-002'
import { signatureCertificationDataClient } from '#/lib/signature-certification'

import {
  ActionButtons,
  AmendmentSection,
  DraftCommentsTray,
  ReturnedCommentsBanner,
  SignaturePanel,
  WorkspaceHeader,
} from './-revision-page'
import {
  buildApprovalSteps,
  buildStepperState,
  canCommentOnRevision,
  checksGateReason,
  renderError,
  reviewChecksGate,
  statusLabel,
} from './-revision-page-helpers'

async function render(ui: React.ReactNode) {
  const root = createRootRoute({
    beforeLoad: () => ({
      auth: {
        user: { id: 'reviewer-a', name: 'Reviewer A' },
        workspace: { id: 'ws-1', role: 'owner' },
      },
      user: { id: 'reviewer-a', name: 'Reviewer A' },
      workspace: { id: 'ws-1', role: 'owner' },
    }),
    component: () => <Outlet />,
  })

  const route = createRoute({
    getParentRoute: () => root,
    path: '/review/$revisionId',
    component: () => ui,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/review/rev-1'] }),
  })

  await router.load()

  return { router, ...renderRaw(<RouterProvider router={router} />) }
}

function submission(
  overrides: Partial<ReviewSubmissionWire> = {},
): ReviewSubmissionWire {
  return {
    id: 'sub-1',
    workspace_id: 'ws-1',
    record_id: 'rec-1',
    revision_id: 'rev-1',
    state: 'submitted',
    workflow_definition_key: 'default-scientific-review',
    workflow_definition_version: 1,
    assigned_reviewer_user_ids: ['reviewer-a'],
    submitted_by_user_id: 'owner-a',
    submitted_session_id: 'session-owner-a',
    submitted_role: 'authenticated',
    submitted_at: new Date().toISOString(),
    due_at: null,
    idempotency_key: 'idem-1',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  }
}

const DIGEST = 'a'.repeat(64)

function passingCheckResult() {
  return {
    id: 'check-1',
    workspace_id: 'ws-1',
    record_id: 'rec-1',
    revision_id: 'rev-1',
    check_definition_key: 'default',
    check_definition_version: 1,
    revision_integrity_digest: DIGEST,
    check_definition_digest: DIGEST,
    input_digest: DIGEST,
    overall_status: 'pass',
    pass_count: 1,
    blocking_failure_count: 0,
    warning_failure_count: 0,
    info_failure_count: 0,
    results: [],
    run_by_user_id: 'reviewer-a',
    run_session_id: 'session-owner-a',
    run_role: 'authenticated',
    run_at: '2026-10-04T12:00:00Z',
    idempotency_key: 'check-key',
    created_at: '2026-10-04T12:00:00Z',
  }
}

function isDisabled(name: string): boolean {
  return screen.getByRole('button', { name }).hasAttribute('disabled')
}

afterEach(() => cleanup())

describe('statusLabel', () => {
  it('maps known states to human-readable labels', async () => {
    expect(statusLabel('submitted')).toBe('In review')
    expect(statusLabel('approved')).toBe('Approved')
    expect(statusLabel('returned')).toBe('Changes requested')
  })

  it('falls back to the raw state for unknown values', async () => {
    expect(statusLabel('unknown-state')).toBe('unknown-state')
  })
})

describe('buildApprovalSteps', () => {
  it('starts with submission and ends with signed & locked', async () => {
    const steps = buildApprovalSteps(submission())
    expect(steps[0].id).toBe('submission')
    expect(steps.map((step) => step.id).slice(-2)).toEqual([
      'approved',
      'signed',
    ])
    expect(steps.at(-1)?.title).toBe('Signed & locked')
  })

  it('leaves out the signing step when nothing can be signed', async () => {
    const steps = buildApprovalSteps(submission(), { includeSigning: false })
    expect(steps.at(-1)?.id).toBe('approved')
  })

  it('returns an empty list when there is no submission', async () => {
    expect(buildApprovalSteps(null)).toEqual([])
  })
})

describe('reviewChecksGate', () => {
  // SAFETY: the gate reads the integrity digest, the blocking-failure count, the overall status and the run time; this fixture supplies all four and the rest of the wire type is unread here.
  const result = (overrides: Partial<ReviewCheckResultWire> = {}) =>
    ({
      revision_integrity_digest: DIGEST,
      blocking_failure_count: 0,
      overall_status: 'pass',
      run_at: '2026-10-29T10:00:00Z',
      ...overrides,
    }) as ReviewCheckResultWire

  it('waits while no check has run for this version', async () => {
    expect(reviewChecksGate([], DIGEST)).toBe('running')
    expect(
      reviewChecksGate([result({ revision_integrity_digest: 'old' })], DIGEST),
    ).toBe('running')
  })

  it('passes on a clean latest run and fails on a blocking failure', async () => {
    expect(reviewChecksGate([result()], DIGEST)).toBe('passed')
    expect(
      reviewChecksGate(
        [
          result({ run_at: '2026-10-29T09:00:00Z' }),
          result({ blocking_failure_count: 1, overall_status: 'fail' }),
        ],
        DIGEST,
      ),
    ).toBe('failed')
  })

  it('stays open when the results cannot be read', async () => {
    expect(reviewChecksGate(null, DIGEST)).toBe('unknown')
    expect(checksGateReason('unknown')).toBeNull()
    expect(checksGateReason('passed')).toBeNull()
    expect(checksGateReason('failed')).toMatch(/fixed the failed check/)
  })
})

describe('buildStepperState', () => {
  const nameOf = (id: string) => `Name of ${id}`

  it('marks the active review step when submitted', async () => {
    const state = buildStepperState(submission(), [], nameOf)
    expect(state.submission.state).toBe('completed')
    expect(state.submission.actor?.name).toBe(
      `Name of ${submission().submitted_by_user_id}`,
    )

    const activeKey = Object.keys(state).find(
      (k) => k !== 'submission' && k !== 'approved',
    )

    expect(activeKey).toBeDefined()
    expect(state[activeKey!].state).toBe('active')
  })

  it('marks the approved step completed when approved', async () => {
    const state = buildStepperState(
      submission({ state: 'approved' }),
      [],
      nameOf,
    )

    expect(state.approved.state).toBe('completed')
  })

  it('keeps signed & locked waiting until someone has signed', async () => {
    const approved = submission({ state: 'approved' })
    expect(buildStepperState(approved, [], nameOf).signed.state).toBe('active')

    const signed = buildStepperState(approved, [], nameOf, {
      signers: ['reviewer-a'],
    })

    expect(signed.signed.state).toBe('completed')
    expect(signed.signed.actor?.name).toBe('Name of reviewer-a')
  })

  it('marks the approved step unavailable when rejected', async () => {
    const state = buildStepperState(
      submission({ state: 'rejected' }),
      [],
      nameOf,
    )

    expect(state.approved.state).toBe('unavailable')
  })

  it('marks a step unavailable when withdrawn', async () => {
    const state = buildStepperState(
      submission({ state: 'withdrawn' }),
      [],
      nameOf,
    )

    const unavailable = Object.values(state).find(
      (s) => s.state === 'unavailable',
    )

    expect(unavailable).toBeDefined()
  })

  it('reflects a recorded decision on the active step', async () => {
    const decisions = [
      {
        id: 'dec-1',
        workspace_id: 'ws-1',
        submission_id: 'sub-1',
        revision_id: 'rev-1',
        record_id: 'rec-1',
        decision: 'approve' as const,
        note: null,
        revision_integrity_digest: DIGEST,
        actor_user_id: 'reviewer-a',
        actor_session_id: 'session-a',
        actor_role: 'authenticated',
        created_at: new Date().toISOString(),
      },
    ]

    const state = buildStepperState(submission(), decisions, nameOf)

    const activeKey = Object.keys(state).find(
      (k) => k !== 'submission' && k !== 'approved',
    )

    expect(state[activeKey!].state).toBe('completed')
    expect(state[activeKey!].actor?.name).toBe('Name of reviewer-a')
  })
})

describe('renderError — stale / superseded / permission-loss surfacing', () => {
  it('maps the not-active guard (SB004) to a clear message', async () => {
    expect(renderError(new DataClientError('SB004', 'x', 409))).toMatch(
      /no longer active/i,
    )
  })

  it('maps the stale-state guard (SB005) to a refresh prompt', async () => {
    expect(renderError(new DataClientError('SB005', 'x', 409))).toMatch(
      /state changed/i,
    )
    expect(renderError(new DataClientError('SB005', 'x', 409))).toMatch(
      /refresh/i,
    )
  })

  it('maps the superseded guard (SB006) to an actionable message', async () => {
    expect(renderError(new DataClientError('SB006', 'x', 409))).toMatch(
      /superseded/i,
    )
  })

  it('maps the digest-mismatch guard (SB001) to a refresh prompt', async () => {
    expect(renderError(new DataClientError('SB001', 'x', 409))).toMatch(
      /refresh/i,
    )
  })

  it('maps a permission-denied code to a permission message', async () => {
    expect(renderError(new DataClientError('42501', 'denied', 403))).toMatch(
      /permission/i,
    )
    expect(
      renderError(new DataClientError('permission_denied', 'denied', 403)),
    ).toMatch(/permission/i)
  })

  it('falls back to the error message for unknown DataClientError codes', async () => {
    expect(renderError(new DataClientError('XYZ', 'boom', 500))).toBe('boom')
  })

  it('handles plain Error objects', async () => {
    expect(renderError(new Error('network down'))).toBe('network down')
  })
})

function makePermission({
  canReview,
  canWithdraw,
  reviewBlockedReason = null,
  withdrawBlockedReason = null,
}: {
  canReview: boolean
  canWithdraw: boolean
  reviewBlockedReason?:
    'not_active' | 'superseded' | 'not_assigned_reviewer' | null
  withdrawBlockedReason?: 'not_active' | 'superseded' | 'not_submitter' | null
}) {
  return {
    canReview,
    canWithdraw,
    reviewBlockedReason,
    withdrawBlockedReason,
  }
}

async function renderActionButtons({
  permission,
  digest = DIGEST,
  onAfterDecision = vi
    .fn<
      (kind: ReviewDecisionKind, input: ReviewDecisionInput) => Promise<void>
    >()
    .mockResolvedValue(undefined),
  sub = submission(),
  approveBlockedReason = null,
}: {
  approveBlockedReason?: string | null
  permission: ReturnType<typeof makePermission>
  digest?: string | null
  onAfterDecision?: (
    kind: ReviewDecisionKind,
    input: ReviewDecisionInput,
  ) => Promise<void>
  sub?: ReviewSubmissionWire
}) {
  return await render(
    <ActionButtons
      submission={sub}
      permission={permission}
      integrityDigest={digest}
      approveBlockedReason={approveBlockedReason}
      onAfterDecision={onAfterDecision}
    />,
  )
}

describe('ActionButtons — checks gate', () => {
  it('holds Approve, and says why, until the checks allow it', async () => {
    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
      approveBlockedReason: 'Approve is available once the checks have run.',
    })
    expect(isDisabled('Approve')).toBe(true)
    expect(isDisabled('Request changes')).toBe(false)
    expect(isDisabled('Reject')).toBe(false)
    expect(
      screen.getByText('Approve is available once the checks have run.'),
    ).toBeTruthy()
  })
})

describe('ActionButtons — permission guards', () => {
  it('enables the review actions for an active assigned reviewer', async () => {
    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
    })
    expect(isDisabled('Approve')).toBe(false)
    expect(isDisabled('Request changes')).toBe(false)
    expect(isDisabled('Reject')).toBe(false)
  })

  it('offers no review actions for a terminal / non-active review', async () => {
    await renderActionButtons({
      permission: makePermission({
        canReview: false,
        canWithdraw: false,
        reviewBlockedReason: 'not_active',
      }),
    })
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Request changes' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull()
  })

  it('offers no review actions when the revision is superseded', async () => {
    await renderActionButtons({
      permission: makePermission({
        canReview: false,
        canWithdraw: false,
        reviewBlockedReason: 'superseded',
      }),
    })
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })

  it('offers no review actions to a non-assigned reviewer (permission loss)', async () => {
    await renderActionButtons({
      permission: makePermission({
        canReview: false,
        canWithdraw: false,
        reviewBlockedReason: 'not_assigned_reviewer',
      }),
    })
    expect(screen.queryByRole('button', { name: 'Request changes' })).toBeNull()
  })

  it('enables withdraw for the submitter on an active review', async () => {
    await renderActionButtons({
      permission: makePermission({ canReview: false, canWithdraw: true }),
    })
    expect(isDisabled('Withdraw')).toBe(false)
  })

  it('offers no withdraw to a non-submitter', async () => {
    await renderActionButtons({
      permission: makePermission({
        canReview: true,
        canWithdraw: false,
        withdrawBlockedReason: 'not_submitter',
      }),
    })
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull()
  })

  it('disables all actions when the integrity digest is missing', async () => {
    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: true }),
      digest: null,
    })
    expect(screen.getByText(/Fingerprint unavailable/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })
})

describe('ActionButtons — confirmation consequence text', () => {
  it('states the explicit consequence for approve before confirming', async () => {
    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(
      within(dialog).getByText(/approving the version that was submitted/),
    ).toBeTruthy()
  })

  it('states the explicit consequence for reject before confirming', async () => {
    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(
      within(dialog).getByText(/Closes the review as rejected/),
    ).toBeTruthy()
  })

  it('states the explicit consequence for request changes', async () => {
    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(
      within(dialog).getByText(/Returns the submission to the author/),
    ).toBeTruthy()
  })

  it('names the next state and warns it cannot be undone in every dialog', async () => {
    await render(
      <ActionButtons
        submission={submission()}
        permission={makePermission({ canReview: true, canWithdraw: false })}
        integrityDigest={DIGEST}
        onAfterDecision={vi.fn().mockResolvedValue(undefined)}
      />,
    )

    const cases: Array<[ReviewDecisionKind, string, RegExp]> = [
      ['approve', 'Approve', /Approved/],
      ['request_changes', 'Request changes', /Changes requested/],
      ['reject', 'Reject', /Rejected/],
    ]

    for (const [, label, nextStateRe] of cases) {
      fireEvent.click(screen.getByRole('button', { name: label }))
      const dialog = await screen.findByRole('alertdialog')

      expect(within(dialog).getByText(nextStateRe)).toBeTruthy()
      expect(within(dialog).getByText(/can’t be undone/)).toBeTruthy()

      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    }
  })
})

describe('ActionButtons — approving leads into signing', () => {
  async function renderWithSigning(onApprovedForSigning: () => void) {
    return await render(
      <ActionButtons
        submission={submission()}
        permission={makePermission({ canReview: true, canWithdraw: false })}
        integrityDigest={DIGEST}
        onAfterDecision={vi.fn().mockResolvedValue(undefined)}
        onApprovedForSigning={onApprovedForSigning}
      />,
    )
  }

  it('opens signing after Approve without needing the shortcut', async () => {
    const onApprovedForSigning = vi.fn()
    await renderWithSigning(onApprovedForSigning)
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(onApprovedForSigning).toHaveBeenCalledTimes(1))
  })

  it('does not open signing after a return', async () => {
    const onApprovedForSigning = vi.fn()
    await renderWithSigning(onApprovedForSigning)
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Request changes' }),
    )
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(onApprovedForSigning).not.toHaveBeenCalled()
  })
})

describe('ActionButtons — stale and permission-loss error surfacing', () => {
  it('surfaces a stale-state error when the review changed before the action landed', async () => {
    const onAfterDecision = vi
      .fn()
      .mockRejectedValue(
        new DataClientError('SB005', 'review state changed', 409),
      )

    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
      onAfterDecision,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText(/review state changed/i)).toBeTruthy()
    expect(onAfterDecision).toHaveBeenCalledTimes(1)
  })

  it('surfaces a superseded-revision error from the RPC', async () => {
    const onAfterDecision = vi
      .fn()
      .mockRejectedValue(
        new DataClientError('SB006', 'revision is superseded', 409),
      )

    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
      onAfterDecision,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText(/superseded/i)).toBeTruthy()
  })

  it('surfaces a permission-loss error from the RPC', async () => {
    const onAfterDecision = vi
      .fn()
      .mockRejectedValue(new DataClientError('42501', 'permission denied', 403))

    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
      onAfterDecision,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }))
    expect(await screen.findByText(/permission/i)).toBeTruthy()
  })
})

describe('deriveReviewActionPermission integration', () => {
  it('blocks a non-reviewer and a non-submitter entirely', async () => {
    const p = deriveReviewActionPermission({
      state: 'submitted',
      supersededByRevisionId: null,
      assignedReviewerUserIds: ['reviewer-a'],
      submittedByUserId: 'owner-a',
      currentUserId: 'outsider',
    })

    expect(p.canReview).toBe(false)
    expect(p.canWithdraw).toBe(false)
  })
})

describe('WorkspaceHeader — post-submission navigation', () => {
  const revision = {
    id: 'rev-1',
    record_id: 'rec-1',
    structure_version: 1,
    metadata_version: 1,
    metadata_snapshot: {},
    block_snapshot: [],
    reason: 'submit',
    superseded_by_revision_id: null,
    created_at: '2026-08-19T00:00:00.000Z',
    created_by_user_id: 'owner-a',
  }

  it('links the working Notebook and the submitted evidence snapshot', async () => {
    await render(
      <WorkspaceHeader
        submission={submission()}
        record={{ identifier: 'EXP-2025-0001', title: 'Virus Stability' }}
        projectTitle="Stability"
        revision={revision}
        permission={null}
        isLocked={false}
        lockedAt={null}
        lockedByRevisionId={null}
        recordId="rec-1"
      />,
    )
    expect(
      screen
        .getByRole('link', { name: 'Open working notebook' })
        .getAttribute('href'),
    ).toBe('/records/rec-1')
    expect(
      screen
        .getByRole('link', { name: 'View submitted evidence' })
        .getAttribute('href'),
    ).toBe('/evidence/rev-1')
  })

  it('omits the links when the record is unknown', async () => {
    await render(
      <WorkspaceHeader
        submission={null}
        record={null}
        projectTitle={null}
        revision={revision}
        permission={null}
        isLocked={false}
        lockedAt={null}
        lockedByRevisionId={null}
        recordId={null}
      />,
    )
    expect(screen.queryByText('Open working notebook')).toBeNull()
    expect(screen.queryByText('View submitted evidence')).toBeNull()
  })
})

describe('witness picker effective project authority', () => {
  it('refuses a witness who cannot read the record, with the reason, before any call is made', async () => {
    const rpc = vi
      .spyOn(reviewsDataClient, 'rpc')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce([
        {
          user_id: 'view-only',
          name: 'View only',
          workspace_role: 'member',
          can_read_record: true,
        },
        {
          user_id: 'unreadable-admin',
          name: 'Unreadable admin',
          workspace_role: 'admin',
          can_read_record: false,
        },
      ])

    const list = vi.spyOn(reviewsDataClient, 'list').mockResolvedValue([])

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    try {
      await render(
        <QueryClientProvider client={queryClient}>
          <SignaturePanel
            submission={submission()}
            revision={{
              id: 'rev-1',
              record_id: 'rec-1',
              structure_version: 1,
              metadata_version: 1,
              metadata_snapshot: {},
              block_snapshot: [],
              reason: 'submit',
              superseded_by_revision_id: null,
              created_at: '2026-10-04T12:00:00Z',
              created_by_user_id: 'owner-a',
            }}
            projectId="exact-project"
            signatures={[]}
            integrityDigest={DIGEST}
            currentUserId="owner-a"
            currentUserName="Author"
            open={false}
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>,
      )
      const user = userEvent.setup()

      const picker = await screen.findByLabelText(
        'Request a witness for this frozen revision',
      )

      // SAFETY: the labelled control is the witness picker, which renders as a `<button>`; the assertion lets the suite read its `disabled` property.
      await waitFor(() =>
        expect((picker as HTMLButtonElement).disabled).toBe(false),
      )
      await user.click(picker)

      const witnessList = (await screen.findAllByRole('dialog')).at(-1)!
      await within(witnessList).findByRole('option', { name: /View only/ })
      expect(
        within(witnessList).getByRole('option', { name: /Unreadable admin/ })
          .textContent,
      ).toContain('Can’t read this record')
      await user.keyboard('{Escape}')
      await choose(
        user,
        'Request a witness for this frozen revision',
        /Unreadable admin/,
      )
      expect((await screen.findByRole('alert')).textContent).toContain(
        'Unreadable admin can’t read this record, so they can’t witness it.',
      )
      expect(isDisabled('Request witness')).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Request witness' }))
      expect(rpc.mock.calls.map(([name]) => name)).toEqual([
        'is_workspace_writer',
        'signature_witness_candidates',
      ])
      await choose(
        user,
        'Request a witness for this frozen revision',
        /View only/,
      )
      expect(screen.queryByRole('alert')).toBeNull()
      expect(isDisabled('Request witness')).toBe(false)
    } finally {
      queryClient.clear()
      rpc.mockRestore()
      list.mockRestore()
    }
  })

  it('keeps the picker and the request button in place while the candidates refresh in the background', async () => {
    let release: () => void = () => {}

    const rpc = vi
      .spyOn(reviewsDataClient, 'rpc')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce([
        {
          user_id: 'view-only',
          name: 'View only',
          workspace_role: 'member',
          can_read_record: true,
        },
      ])
      .mockImplementationOnce(
        () =>
          new Promise<never[]>((resolve) => {
            release = () => resolve([])
          }),
      )

    const list = vi.spyOn(reviewsDataClient, 'list').mockResolvedValue([])

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    try {
      await render(
        <QueryClientProvider client={queryClient}>
          <SignaturePanel
            submission={submission()}
            revision={{
              id: 'rev-1',
              record_id: 'rec-1',
              structure_version: 1,
              metadata_version: 1,
              metadata_snapshot: {},
              block_snapshot: [],
              reason: 'submit',
              superseded_by_revision_id: null,
              created_at: '2026-10-04T12:00:00Z',
              created_by_user_id: 'owner-a',
            }}
            projectId="exact-project"
            signatures={[]}
            integrityDigest={DIGEST}
            currentUserId="owner-a"
            currentUserName="Author"
            open={false}
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>,
      )
      const user = userEvent.setup()

      const picker = await screen.findByLabelText(
        'Request a witness for this frozen revision',
      )

      // SAFETY: the labelled control is the witness picker, which renders as a `<button>`; the assertion lets the suite read its `disabled` property.
      await waitFor(() =>
        expect((picker as HTMLButtonElement).disabled).toBe(false),
      )
      await choose(
        user,
        'Request a witness for this frozen revision',
        /View only/,
      )
      await act(async () => {
        void queryClient.invalidateQueries({
          queryKey: ['signature-witness-candidates'],
        })
      })
      await waitFor(() => expect(rpc).toHaveBeenCalledTimes(3))

      expect(screen.queryByText(/loading/i)).toBeNull()
      // SAFETY: the same witness picker `<button>` as above.
      expect((picker as HTMLButtonElement).disabled).toBe(false)
      expect(isDisabled('Request witness')).toBe(false)
      await act(async () => {
        release()
      })
    } finally {
      queryClient.clear()
      rpc.mockRestore()
      list.mockRestore()
    }
  })

  it('offers the candidate list the server returns and disables a revoked selection without granting access', async () => {
    const rpc = vi
      .spyOn(reviewsDataClient, 'rpc')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce([
        {
          user_id: 'view-only',
          name: 'View only',
          workspace_role: 'member',
          can_read_record: true,
        },
      ])
      .mockResolvedValueOnce([])

    const list = vi.spyOn(reviewsDataClient, 'list').mockResolvedValue([])

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    try {
      await render(
        <QueryClientProvider client={queryClient}>
          <SignaturePanel
            submission={submission()}
            revision={{
              id: 'rev-1',
              record_id: 'rec-1',
              structure_version: 1,
              metadata_version: 1,
              metadata_snapshot: {},
              block_snapshot: [],
              reason: 'submit',
              superseded_by_revision_id: null,
              created_at: '2026-10-04T12:00:00Z',
              created_by_user_id: 'owner-a',
            }}
            projectId="exact-project"
            signatures={[]}
            integrityDigest={DIGEST}
            currentUserId="owner-a"
            currentUserName="Author"
            open={false}
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>,
      )
      const user = userEvent.setup()

      const picker = await screen.findByLabelText(
        'Request a witness for this frozen revision',
      )

      // SAFETY: the labelled control is the witness picker, which renders as a `<button>`; the assertion lets the suite read its `disabled` property.
      await waitFor(() =>
        expect((picker as HTMLButtonElement).disabled).toBe(false),
      )
      await choose(
        user,
        'Request a witness for this frozen revision',
        /View only/,
      )
      expect(isDisabled('Request witness')).toBe(false)
      await act(async () => {
        await queryClient.invalidateQueries({
          queryKey: ['signature-witness-candidates'],
        })
      })
      await waitFor(() => expect(isDisabled('Request witness')).toBe(true))
      expect(
        screen.getByText(
          'No other member of this project may witness this revision, so there is nobody to ask',
        ),
      ).toBeTruthy()
      expect(rpc.mock.calls.map(([name]) => name)).toEqual([
        'is_workspace_writer',
        'signature_witness_candidates',
        'signature_witness_candidates',
      ])
    } finally {
      queryClient.clear()
      rpc.mockRestore()
      list.mockRestore()
    }
  })
})

function commentWire(
  id: string,
  overrides: Partial<CommentWire> = {},
): CommentWire {
  return {
    id,
    workspace_id: 'ws-1',
    revision_id: 'rev-1',
    record_id: 'rec-1',
    sheet_instance_id: null,
    root_id: id,
    parent_id: null,
    target_kind: 'revision',
    target: {},
    body: `${id} evidence`,
    mentions: [],
    state: 'open',
    resolved_at: null,
    resolved_by_user_id: null,
    author_user_id: 'reviewer-a',
    created_at: '2026-10-10T00:00:00.000Z',
    updated_at: '2026-10-10T00:00:00.000Z',
    ...overrides,
  }
}

describe('REV-01.3 — return carries the draft comment count', () => {
  it('labels the request-changes action with the drafts it will send', async () => {
    await render(
      <ActionButtons
        submission={submission()}
        permission={makePermission({ canReview: true, canWithdraw: false })}
        integrityDigest={DIGEST}
        draftCommentCount={2}
        onAfterDecision={vi.fn().mockResolvedValue(undefined)}
      />,
    )
    expect(
      screen.getByRole('button', { name: 'Return with 2 comments' }),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Request changes' })).toBeNull()
  })

  it('keeps the plain label when there are no drafts', async () => {
    await render(
      <ActionButtons
        submission={submission()}
        permission={makePermission({ canReview: true, canWithdraw: false })}
        integrityDigest={DIGEST}
        onAfterDecision={vi.fn().mockResolvedValue(undefined)}
      />,
    )
    expect(screen.getByRole('button', { name: 'Request changes' })).toBeTruthy()
  })

  it('states that the return publishes its drafts when confirming', async () => {
    await render(
      <ActionButtons
        submission={submission()}
        permission={makePermission({ canReview: true, canWithdraw: false })}
        integrityDigest={DIGEST}
        draftCommentCount={1}
        onAfterDecision={vi.fn().mockResolvedValue(undefined)}
      />,
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Return with 1 comment' }),
    )
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/sends your 1 draft comment/)).toBeTruthy()
  })
})

describe('REV-01.3 — private draft tray', () => {
  it('shows drafts as not sent and lets the reviewer edit or delete them', async () => {
    const drafts = [
      newDraft({ targetKind: 'revision', target: {}, body: 'first draft' }),
      newDraft({
        targetKind: 'block',
        target: { blockId: 'b1' },
        body: 'second draft',
      }),
    ]

    const onEdit = vi.fn()
    const onDelete = vi.fn()
    await render(
      <DraftCommentsTray drafts={drafts} onEdit={onEdit} onDelete={onDelete} />,
    )

    expect(screen.getByText('2 draft comments')).toBeTruthy()
    expect(screen.getByText(/not visible to the author/)).toBeTruthy()
    expect(screen.getByText('first draft')).toBeTruthy()
    expect(screen.getAllByText('draft · not sent')).toHaveLength(2)

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Delete draft comment' })[0],
    )
    expect(onDelete).toHaveBeenCalledWith(drafts[0].id)

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Edit draft comment' })[0],
    )
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Draft comment body' }),
      {
        target: { value: 'first draft, edited' },
      },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onEdit).toHaveBeenCalledWith(drafts[0].id, 'first draft, edited')
  })

  it('renders nothing when there are no drafts', async () => {
    const { container } = await render(
      <DraftCommentsTray drafts={[]} onEdit={vi.fn()} onDelete={vi.fn()} />,
    )

    expect(container.querySelector('[aria-label="Draft comments"]')).toBeNull()
  })
})

describe('REV-01.3 — author returned banner', () => {
  it('names the returned comment count and blocks resubmit while open', async () => {
    const onGoToComment = vi.fn()
    await render(
      <ReturnedCommentsBanner
        openCommentCount={1}
        returnedByName="Reviewer A"
        returnedAt="2026-10-10T00:00:00.000Z"
        recordId="rec-1"
        onGoToComment={onGoToComment}
      />,
    )
    expect(
      screen.getByText(/1 comment to resolve before you resubmit/),
    ).toBeTruthy()

    expect(screen.getByRole('status').textContent).toContain('by Reviewer A')
    const resubmit = screen.getByRole('button', { name: 'Resubmit (1 open)' })
    expect(resubmit.hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Go to comment' }))
    expect(onGoToComment).toHaveBeenCalledTimes(1)
  })

  it('offers resubmit once every returned comment is resolved', async () => {
    await render(
      <ReturnedCommentsBanner
        openCommentCount={0}
        returnedByName="Reviewer A"
        returnedAt="2026-10-10T00:00:00.000Z"
        recordId="rec-1"
        onGoToComment={vi.fn()}
      />,
    )
    expect(
      screen.getByText(/0 comments to resolve before you resubmit/),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: 'Resubmit' }).getAttribute('href'),
    ).toBe('/records/rec-1')
    expect(screen.queryByRole('button', { name: /Resubmit/ })).toBeNull()
  })
})

describe('REV-01.3 — author resolve and reply path', () => {
  it('lets the author comment on a returned review', async () => {
    expect(
      canCommentOnRevision({
        canReview: false,
        canWithdraw: false,
        state: 'returned',
      }),
    ).toBe(true)

    expect(
      canCommentOnRevision({
        canReview: true,
        canWithdraw: false,
        state: 'submitted',
      }),
    ).toBe(true)

    expect(
      canCommentOnRevision({
        canReview: false,
        canWithdraw: false,
        state: 'submitted',
      }),
    ).toBe(false)
  })

  it('resolves a returned thread and replies to it through the comment RPCs', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    })

    client.setQueryData(commentsQueryKeys.forRevision('rev-1'), [
      commentWire('root-1'),
    ])

    const rpc = vi
      .spyOn(reviewsDataClient, 'rpc')
      .mockResolvedValue({ id: 'root-1', state: 'resolved' })

    const list = vi
      .spyOn(reviewsDataClient, 'list')
      .mockResolvedValue([commentWire('root-1')])

    try {
      await render(
        <QueryClientProvider client={client}>
          <CommentPanel
            revisionId="rev-1"
            targetKind="revision"
            target={{}}
            currentUserId="owner-a"
            currentUserName="Priya"
            canComment
          />
        </QueryClientProvider>,
      )

      fireEvent.click(
        await screen.findByRole('button', { name: 'Resolve thread' }),
      )
      await waitFor(() =>
        expect(rpc).toHaveBeenCalledWith('resolve_comment_thread', {
          p_comment_id: 'root-1',
        }),
      )

      fireEvent.click(screen.getByRole('button', { name: 'Reply to thread' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Reply body' }), {
        target: { value: 'Corrected the dilution factor.' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Send reply' }))
      await waitFor(() =>
        expect(rpc).toHaveBeenCalledWith('reply_to_comment', {
          p_parent_id: 'root-1',
          p_body: 'Corrected the dilution factor.',
          p_mentions: [],
        }),
      )
    } finally {
      rpc.mockRestore()
      list.mockRestore()
      client.clear()
    }
  })
})

function certifiedReviewer(userId: string) {
  return {
    userId,
    name: 'Reviewer A',
    statementVersion: 1,
    certifiedAt: '2026-10-04T12:01:00Z',
    revokedAt: null,
    identityVerifiedAt: '2026-10-04T12:00:00Z',
    identityVerifiedBy: 'admin',
    verifiedEmail: 'reviewer.a@sheetbase.test',
    verificationRequested: false,
    authMethod: 'password',
  }
}

describe('R5-SHELL-05 — signing session expiry and lockout', () => {
  async function renderSigningPanel() {
    const rpc = vi.spyOn(reviewsDataClient, 'rpc').mockResolvedValue(true)

    const list = vi
      .spyOn(reviewsDataClient, 'list')
      .mockImplementation(async (resource: string) =>
        resource === 'review_check_results' ? [passingCheckResult()] : [],
      )

    const onOpenChange = vi.fn()

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const certifications = certifiedReviewer('reviewer-a')

    const certificationsRpc = vi
      .spyOn(signatureCertificationDataClient, 'rpc')
      .mockResolvedValue([
        {
          user_id: certifications.userId,
          name: certifications.name,
          statement_version: certifications.statementVersion,
          certified_at: certifications.certifiedAt,
          revoked_at: certifications.revokedAt,
          identity_verified_at: certifications.identityVerifiedAt,
          identity_verified_by: certifications.identityVerifiedBy,
          verified_email: certifications.verifiedEmail,
          verification_requested: certifications.verificationRequested,
          auth_method: certifications.authMethod,
          current_statement_version: certifications.statementVersion,
        },
      ])

    const view = await render(
      <QueryClientProvider client={queryClient}>
        <SignaturePanel
          submission={submission()}
          revision={{
            id: 'rev-1',
            record_id: 'rec-1',
            structure_version: 1,
            metadata_version: 1,
            metadata_snapshot: {},
            block_snapshot: [],
            reason: 'submit',
            superseded_by_revision_id: null,
            created_at: '2026-10-04T12:00:00Z',
            created_by_user_id: 'owner-a',
          }}
          projectId={null}
          signatures={[]}
          integrityDigest={DIGEST}
          currentUserId="reviewer-a"
          currentUserName="Reviewer A"
          open
          onOpenChange={onOpenChange}
        />
      </QueryClientProvider>,
    )

    await screen.findByLabelText('Signing password')
    fireEvent.change(screen.getByLabelText('Signing password'), {
      target: { value: 'local-signing-password' },
    })
    fireEvent.change(screen.getByLabelText('Type your name to confirm'), {
      target: { value: 'Reviewer A' },
    })

    return {
      rpc,
      list,
      queryClient,
      onOpenChange,
      router: view.router,
      certificationsRpc,
    }
  }

  it('returns to the review to sign again when the session ended mid-signing', async () => {
    const { rpc, list, queryClient, onOpenChange, router, certificationsRpc } =
      await renderSigningPanel()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { message: 'Sign in again.', code: 'session_expired' },
          { status: 401 },
        ),
      ),
    )

    try {
      fireEvent.click(screen.getByRole('button', { name: 'Sign' }))
      await waitFor(() =>
        expect(router.state.location.pathname).toBe('/sign-in'),
      )

      expect(router.state.location.search).toMatchObject({
        state: 'expired-signing',
        next: '/review/rev-1',
      })
      expect(rpc.mock.calls.map((call) => call[0])).not.toContain(
        'sign_revision',
      )
      expect(onOpenChange).toHaveBeenCalledWith(false)
    } finally {
      vi.unstubAllGlobals()
      certificationsRpc.mockRestore()
      rpc.mockRestore()
      list.mockRestore()
      queryClient.clear()
    }
  })

  it('refuses to sign while locked, whatever URL reached the dialog', async () => {
    const { rpc, list, queryClient, router, certificationsRpc } =
      await renderSigningPanel()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            message:
              'Signing is locked for 15 minutes after three failed attempts.',
          },
          { status: 423 },
        ),
      ),
    )

    try {
      fireEvent.click(screen.getByRole('button', { name: 'Sign' }))
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain(
        'Signing is locked for 15 minutes after three failed attempts.',
      )

      expect(rpc.mock.calls.map((call) => call[0])).not.toContain(
        'sign_revision',
      )
      expect(router.state.location.pathname).toBe('/review/rev-1')
    } finally {
      vi.unstubAllGlobals()
      certificationsRpc.mockRestore()
      rpc.mockRestore()
      list.mockRestore()
      queryClient.clear()
    }
  })
})

function revisionFixture() {
  return {
    id: 'rev-1',
    record_id: 'rec-1',
    structure_version: 1,
    metadata_version: 1,
    metadata_snapshot: {},
    block_snapshot: [],
    reason: 'submit',
    superseded_by_revision_id: null,
    created_at: '2026-10-04T12:00:00Z',
    created_by_user_id: 'owner-a',
  }
}

async function renderSignaturePanel(
  overrides: { currentUserId?: string; currentUserName?: string } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  await render(
    <QueryClientProvider client={queryClient}>
      <SignaturePanel
        submission={submission()}
        revision={revisionFixture()}
        projectId="exact-project"
        signatures={[]}
        integrityDigest={DIGEST}
        currentUserId={overrides.currentUserId ?? 'reviewer-a'}
        currentUserName={overrides.currentUserName ?? 'Reviewer A'}
        open={false}
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>,
  )

  return queryClient
}

describe('QA-182 — the decision dialog owns its pending state', () => {
  it('stays open and blocks a second submit until the decision lands', async () => {
    let land: () => void = () => {}

    const onAfterDecision = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          land = resolve
        }),
    )

    await renderActionButtons({
      permission: makePermission({ canReview: true, canWithdraw: false }),
      onAfterDecision,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))

    const pending = await within(dialog).findByRole('button', {
      name: 'Submitting…',
    })

    expect(pending.hasAttribute('disabled')).toBe(true)
    fireEvent.click(pending)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(onAfterDecision).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alertdialog')).toBeTruthy()

    await act(async () => {
      land()
    })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('keeps an amendment refusal inside its dialog instead of dismissing it', async () => {
    const amendment = vi
      .spyOn(sign002DataClient, 'rpc')
      .mockRejectedValueOnce(new Error('amendment refused by the server'))

    const onAfterAmendment = vi.fn(async () => {})
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <AmendmentSection
          recordId="rec-1"
          onAfterAmendment={onAfterAmendment}
        />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Start amendment' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(
      within(dialog).getByLabelText('Reason for the amendment'),
      { target: { value: 'Wrong buffer recorded' } },
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Confirm amendment' }),
    )

    expect(
      await within(dialog).findByText('amendment refused by the server'),
    ).toBeTruthy()

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(amendment).toHaveBeenCalledTimes(1)
    expect(onAfterAmendment).not.toHaveBeenCalled()
    amendment.mockRestore()
  })

  it('will not start an amendment without a reason', async () => {
    const amendment = vi.spyOn(sign002DataClient, 'rpc').mockResolvedValue([])
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <AmendmentSection recordId="rec-1" onAfterAmendment={async () => {}} />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Start amendment' }))
    const dialog = await screen.findByRole('dialog')
    expect(
      within(dialog)
        .getByRole('button', { name: 'Confirm amendment' })
        .hasAttribute('disabled'),
    ).toBe(true)
    expect(amendment).not.toHaveBeenCalled()
    amendment.mockRestore()
  })
})

describe('QA-183 — an unusable witness picker states why', () => {
  it('explains a failed member lookup instead of a greyed select', async () => {
    const rpc = vi
      .spyOn(reviewsDataClient, 'rpc')
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('nope'))

    const list = vi.spyOn(reviewsDataClient, 'list').mockResolvedValue([])
    const queryClient = await renderSignaturePanel()

    try {
      await waitFor(() =>
        expect(
          screen
            .getByLabelText('Request a witness for this frozen revision')
            .hasAttribute('disabled'),
        ).toBe(true),
      )
      expect(
        screen.getByText(/members who may witness couldn’t be loaded/i),
      ).toBeTruthy()
    } finally {
      queryClient.clear()
      rpc.mockRestore()
      list.mockRestore()
    }
  })
})

describe('QA-184 — signing always states why it is unavailable', () => {
  it('says so when the certification lookup failed', async () => {
    const certificationRpc = vi
      .spyOn(signatureCertificationDataClient, 'rpc')
      .mockRejectedValueOnce(new Error('nope'))

    const rpc = vi.spyOn(reviewsDataClient, 'rpc').mockResolvedValue(true)
    const list = vi.spyOn(reviewsDataClient, 'list').mockResolvedValue([])
    const queryClient = await renderSignaturePanel()

    try {
      expect(await screen.findByText(/couldn’t be checked/i)).toBeTruthy()
      expect(screen.queryByRole('dialog')).toBeNull()
    } finally {
      certificationRpc.mockRestore()
      queryClient.clear()
      rpc.mockRestore()
      list.mockRestore()
    }
  })
})
