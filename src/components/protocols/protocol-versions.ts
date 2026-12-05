import type { ProtocolVersion } from '#/lib/controlled-protocols'
import type { ApprovalRequest } from '#/lib/approval-requests'
import type { ApprovalDecision } from '#/components/models/model-approval'

export const protocolVersionsKey = (protocolRecordId: string) =>
  ['ui-port', 'protocol-versions', protocolRecordId] as const

export type RowDialog =
  | { kind: 'approve' | 'return' | 'withdraw'; version: ProtocolVersion }
  | { kind: 'submit'; resume?: ProtocolVersion }

export interface ApprovalFor {
  requests: ApprovalRequest[]
  decisions: ApprovalDecision[]
  pending: ApprovalRequest | null
  latest: ApprovalRequest | null
}
