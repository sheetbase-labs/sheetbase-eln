import {
  approveApprovalRequest,
  submitApprovalRequest,
} from '#/lib/approval-requests'
import type { ApprovalRequest } from '#/lib/approval-requests'
import type { DataClient } from '#/lib/data-client'
import {
  PROTOCOL_REVISION_KIND,
  createProtocolVersion,
  setProtocolVersionStatus,
} from '#/lib/controlled-protocols'
import type { ProtocolVersion } from '#/lib/controlled-protocols'

export const PROTOCOL_APPROVER_ROLES = [
  'admin',
  'owner',
  'reviewer',
  'scientist',
  'steward',
] as const

export const PROTOCOL_REQUIRED_APPROVALS = 2

export const TECHNICAL_REVIEW_ROLES = ['scientist', 'steward'] as const
export const QA_ROLES = ['reviewer', 'admin', 'owner'] as const

export interface SubmitRevisionInput {
  workspaceId: string
  protocolRecordId: string
  changeSummary: string

  existingVersion?: Pick<ProtocolVersion, 'id' | 'status'>
}

export async function submitProtocolRevision(
  client: DataClient,
  input: SubmitRevisionInput,
): Promise<{ versionId: string; request: ApprovalRequest }> {
  const summary = input.changeSummary.trim()

  if (!summary) throw new Error('Say what changed in this version.')
  let versionId = input.existingVersion?.id
  let status = input.existingVersion?.status

  if (!versionId) {
    const version = await createProtocolVersion(client, {
      protocolRecordId: input.protocolRecordId,
      changeSummary: summary,
    })

    versionId = version.id
    status = version.status
  }

  if (status === 'draft') {
    await setProtocolVersionStatus(client, {
      protocolVersionId: versionId,
      status: 'in_review',
      reason: summary,
    })
  }

  const request = await submitApprovalRequest(client, {
    workspaceId: input.workspaceId,
    objectKind: PROTOCOL_REVISION_KIND,
    objectId: versionId,
    requiredApproverRoles: [...PROTOCOL_APPROVER_ROLES],
    reason: summary,
    requireIndependence: true,
    requiredApprovals: PROTOCOL_REQUIRED_APPROVALS,
  })

  return { versionId, request }
}

export interface ApproveRevisionResult {
  request: ApprovalRequest

  effective: boolean

  releaseError?: string
}

export async function approveProtocolRevision(
  client: DataClient,
  input: { requestId: string; versionId: string; reason?: string },
): Promise<ApproveRevisionResult> {
  const request = await approveApprovalRequest(
    client,
    input.requestId,
    input.reason,
  )

  if (request.state !== 'approved') return { request, effective: false }

  try {
    await makeProtocolVersionEffective(client, input.versionId)

    return { request, effective: true }
  } catch (cause) {
    return {
      request,
      effective: false,
      releaseError:
        cause instanceof Error ? cause.message : 'The release was refused.',
    }
  }
}

export function makeProtocolVersionEffective(
  client: DataClient,
  versionId: string,
): Promise<ProtocolVersion> {
  return setProtocolVersionStatus(client, {
    protocolVersionId: versionId,
    status: 'effective',
    reason: 'Approved',
  })
}

export type ChainStage = 'technical' | 'qa' | 'complete'

export function chainStage(
  decisions: readonly { decision: string; role: string }[],
  approved: boolean,
): ChainStage {
  if (approved) return 'complete'

  const technical = decisions.some((d) => {
    if (d.decision !== 'approved') return false
    const decisionRole = d.role

    return TECHNICAL_REVIEW_ROLES.some((role) => role === decisionRole)
  })

  return technical ? 'qa' : 'technical'
}

export function stageRoles(stage: ChainStage): readonly string[] {
  if (stage === 'technical') return TECHNICAL_REVIEW_ROLES

  if (stage === 'qa') return QA_ROLES

  return []
}
