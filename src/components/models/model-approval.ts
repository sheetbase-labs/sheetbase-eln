import type {
  ApprovalRequest,
  ApprovalRequestState,
} from '#/lib/approval-requests'
import { hasCapability } from '#/lib/capability'
import type { Tone } from '#/components/ui/status'
import { toneOf } from '#/lib/status-tone'

export const APPROVER_ROLE_OPTIONS = [
  'owner',
  'admin',
  'steward',
  'reviewer',
  'scientist',
  'analyst',
] as const

export type ApproverRole = (typeof APPROVER_ROLE_OPTIONS)[number]

export const DEFAULT_APPROVER_ROLES: ApproverRole[] = ['owner', 'reviewer']

export const APPROVAL_REASON_MAX = 500

export interface ApprovalDecision {
  id: string
  request_id: string
  workspace_id: string
  user_id: string
  role: string
  decision: 'approved' | 'returned'
  reason: string | null
  created_at: string
}

export interface ApprovalStatus {
  tone: Tone
  label: string
  detail: string
}

const ROLE_LABELS = new Map([
  ['owner', 'Owner'],
  ['admin', 'Admin'],
  ['steward', 'Steward'],
  ['reviewer', 'Reviewer'],
  ['scientist', 'Scientist'],
  ['analyst', 'Analyst'],
  ['member', 'Scientist'],
  ['viewer', 'Viewer'],
])

export function roleLabel(role: string): string {
  return (
    ROLE_LABELS.get(role) ??
    role.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
  )
}

export function roleList(roles: readonly string[]): string {
  const labels = roles.map(roleLabel)

  if (labels.length <= 1) return labels[0] ?? 'an approver'

  return `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}`
}

function byNewest(a: ApprovalRequest, b: ApprovalRequest): number {
  const at = Date.parse(a.submitted_at)
  const bt = Date.parse(b.submitted_at)

  if (Number.isNaN(at) || Number.isNaN(bt)) return 0

  return (
    bt - at ||
    b.submitted_at.localeCompare(a.submitted_at) ||
    b.id.localeCompare(a.id)
  )
}

export function sortRequestsNewest(
  requests: readonly ApprovalRequest[],
): ApprovalRequest[] {
  return [...requests].sort(byNewest)
}

export function latestRequest(
  requests: readonly ApprovalRequest[],
): ApprovalRequest | null {
  return sortRequestsNewest(requests)[0] ?? null
}

export function pendingRequest(
  requests: readonly ApprovalRequest[],
): ApprovalRequest | null {
  return requests.find((request) => request.state === 'pending') ?? null
}

const STATE_STATUS: Record<
  ApprovalRequestState,
  { tone: Tone; label: string; detail: string }
> = {
  pending: {
    tone: 'review',
    label: 'Awaiting approval',
    detail: 'Locked while an approver reviews it',
  },
  approved: {
    tone: toneOf('approved'),
    label: 'Approved',
    detail: 'Cleared to publish',
  },
  returned: {
    tone: toneOf('returned'),
    label: 'Returned',
    detail: 'Changes were requested',
  },
  withdrawn: {
    tone: toneOf('withdrawn'),
    label: 'Withdrawn',
    detail: 'The submitter withdrew it',
  },
}

export function approvalStatus(
  requests: readonly ApprovalRequest[],
  revision?: number,
): ApprovalStatus {
  const request = pendingRequest(requests) ?? latestRequest(requests)

  if (!request) {
    return {
      tone: 'none',
      label: 'Not submitted',
      detail: 'No approval request yet',
    }
  }

  if (
    request.state === 'approved' &&
    revision !== undefined &&
    request.object_revision !== revision
  ) {
    return {
      tone: 'draft',
      label: 'Approval out of date',
      detail: 'The draft changed after approval',
    }
  }

  return STATE_STATUS[request.state]
}

export function canSubmitForApproval(role: string | null | undefined): boolean {
  return hasCapability(role, 'schema.edit')
}

export function isWorkspaceWriter(role: string | null | undefined): boolean {
  return hasCapability(role, 'record.create')
}

export function isRequiredApprover(
  request: ApprovalRequest | null,
  role: string | null | undefined,
): boolean {
  if (!request || !role) return false

  return request.required_approver_roles.includes(role)
}

export function canDecide(
  request: ApprovalRequest | null,
  userId: string | null | undefined,
  role: string | null | undefined,
): boolean {
  if (!request || request.state !== 'pending') return false

  if (!isWorkspaceWriter(role)) return false

  if (!isRequiredApprover(request, role)) return false

  if (request.approved_by_user_ids.includes(userId ?? '')) return false

  if (request.require_independence && request.submitted_by_user_id === userId) {
    return false
  }

  return true
}

export function canWithdraw(
  request: ApprovalRequest | null,
  userId: string | null | undefined,
  role: string | null | undefined,
): boolean {
  if (!request || request.state !== 'pending') return false

  if (!isWorkspaceWriter(role)) return false

  return (
    request.submitted_by_user_id !== null &&
    request.submitted_by_user_id === userId
  )
}

export function canPublishDraft(
  requests: readonly ApprovalRequest[],
  approvalRequired = false,
  revision?: number,
): boolean {
  if (pendingRequest(requests)) return false

  if (requests.length === 0) return !approvalRequired
  const latest = latestRequest(requests)

  return (
    latest?.state === 'approved' &&
    (revision === undefined || latest.object_revision === revision)
  )
}

export type ApprovalTrailKind =
  'submitted' | 'approved' | 'returned' | 'withdrawn'

export interface ApprovalTrailEntry {
  id: string
  kind: ApprovalTrailKind
  actorUserId: string | null
  role: string | null
  at: string
  reason: string | null
}

export function buildApprovalTrail(
  request: ApprovalRequest,
  decisions: readonly ApprovalDecision[],
): ApprovalTrailEntry[] {
  const entries: ApprovalTrailEntry[] = [
    {
      id: `${request.id}:submitted`,
      kind: 'submitted',
      actorUserId: request.submitted_by_user_id,
      role: null,
      at: request.submitted_at,
      reason: request.reason,
    },
  ]

  const own = decisions.flatMap<ApprovalTrailEntry>((decision) =>
    decision.request_id === request.id
      ? [
          {
            id: decision.id,
            kind: decision.decision,
            actorUserId: decision.user_id,
            role: decision.role,
            at: decision.created_at,
            reason: decision.reason,
          },
        ]
      : [],
  )

  entries.push(...own)

  const terminal = request.state

  if (terminal === 'approved' && !own.some((e) => e.kind === 'approved')) {
    entries.push({
      id: `${request.id}:approved`,
      kind: 'approved',
      actorUserId: request.decided_by_user_id,
      role: null,
      at: request.decided_at ?? request.updated_at,
      reason: request.decision_reason,
    })
  }

  if (terminal === 'returned' && !own.some((e) => e.kind === 'returned')) {
    entries.push({
      id: `${request.id}:returned`,
      kind: 'returned',
      actorUserId: request.decided_by_user_id,
      role: null,
      at: request.decided_at ?? request.updated_at,
      reason: request.decision_reason,
    })
  }

  if (terminal === 'withdrawn') {
    entries.push({
      id: `${request.id}:withdrawn`,
      kind: 'withdrawn',
      actorUserId: request.decided_by_user_id,
      role: null,
      at: request.decided_at ?? request.updated_at,
      reason: request.decision_reason,
    })
  }

  return entries.sort((a, b) => {
    const at = Date.parse(a.at)
    const bt = Date.parse(b.at)

    if (Number.isNaN(at) || Number.isNaN(bt)) return 0

    return at - bt
  })
}

export function approvalActorIds(
  requests: readonly ApprovalRequest[],
  decisions: readonly ApprovalDecision[],
): string[] {
  const ids = new Set<string>()

  for (const request of requests) {
    if (request.submitted_by_user_id) ids.add(request.submitted_by_user_id)

    if (request.decided_by_user_id) ids.add(request.decided_by_user_id)

    for (const id of request.approved_by_user_ids) ids.add(id)
  }

  for (const decision of decisions) ids.add(decision.user_id)

  return [...ids]
}

export function normaliseReason(value: string): string | null {
  const reason = value.trim()

  if (reason.length < 1 || reason.length > APPROVAL_REASON_MAX) return null

  return reason
}
