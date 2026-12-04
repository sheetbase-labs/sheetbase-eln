import type { ApprovalRequest } from '#/lib/approval-requests'

import {
  canDecide,
  isWorkspaceWriter,
} from '#/components/models/model-approval'

export const COLUMN_PROMOTION_KIND = 'column_promotion'

export const columnPromotionsKey = (instanceId?: string) =>
  ['ui-port', 'column-promotions', instanceId ?? 'workspace'] as const

export type PromotionNextStep =
  'decide' | 'waiting' | 'apply' | 'settle' | 'none'

export function promotionNextStep(
  request: ApprovalRequest | null,
  userId: string | null | undefined,
  role: string | null | undefined,
  requestedBy: string,
): PromotionNextStep {
  if (!request) return 'none'

  if (request.state === 'pending') {
    return canDecide(request, userId, role) ? 'decide' : 'waiting'
  }

  if (!isWorkspaceWriter(role)) return 'none'

  if (request.state === 'approved') {
    return userId === requestedBy || role === 'steward' || role === 'admin'
      ? 'apply'
      : 'none'
  }

  return 'settle'
}
