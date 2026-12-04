import { useQuery } from '@tanstack/react-query'

import { DATASET_SCHEMA_VERSION_KIND } from '#/lib/approval-requests'
import type { ApprovalRequest } from '#/lib/approval-requests'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import type { ApprovalDecision } from './model-approval'
import { listByIds } from '#/lib/chunk-ids'

const DECISION_SELECT =
  'id,request_id,workspace_id,user_id,role,decision,reason,created_at'

export interface ModelApprovalIndex {
  requests: ApprovalRequest[]
  decisions: ApprovalDecision[]

  byVersion: Map<string, ApprovalRequest[]>

  byRequest: Map<string, ApprovalDecision[]>
}

export const modelApprovalQueryKeys = {
  index: (
    versionIds: readonly string[],
    objectKind = DATASET_SCHEMA_VERSION_KIND,
  ) =>
    [
      'ui-port',
      'models',
      'approval-index',
      objectKind,
      versionIds.join(','),
    ] as const,
}

function buildIndex(
  requests: ApprovalRequest[],
  decisions: ApprovalDecision[],
): ModelApprovalIndex {
  const byVersion = new Map<string, ApprovalRequest[]>()

  for (const request of requests) {
    const list = byVersion.get(request.object_id) ?? []
    list.push(request)
    byVersion.set(request.object_id, list)
  }

  const byRequest = new Map<string, ApprovalDecision[]>()

  for (const decision of decisions) {
    const list = byRequest.get(decision.request_id) ?? []
    list.push(decision)
    byRequest.set(decision.request_id, list)
  }

  return { requests, decisions, byVersion, byRequest }
}

export function useModelApprovalIndex(
  versionIds: readonly string[],
  client: DataClient = notebookDataClient,
  objectKind = DATASET_SCHEMA_VERSION_KIND,
) {
  const ids = [...new Set(versionIds.filter(Boolean))]

  return useQuery({
    queryKey: modelApprovalQueryKeys.index(ids, objectKind),
    queryFn: async (): Promise<ModelApprovalIndex> => {
      if (ids.length === 0) return buildIndex([], [])

      const requests = (
        await listByIds(ids, (inList) =>
          client.list<ApprovalRequest>(
            'approval_requests',
            `?object_kind=eq.${encodeURIComponent(objectKind)}` +
              `&object_id=in.(${inList})` +
              '&select=id,workspace_id,object_kind,object_id,object_revision,' +
              'required_approver_roles,required_approvals,require_independence,state,' +
              'reason,decision_reason,approved_by_user_ids,submitted_by_user_id,' +
              'submitted_at,decided_by_user_id,decided_at,created_at,updated_at' +
              '&order=created_at.desc',
          ),
        )
      ).sort((a, b) => b.created_at.localeCompare(a.created_at))

      const requestIds = requests.map((request) => request.id)

      const decisions = requestIds.length
        ? (
            await listByIds(requestIds, (inList) =>
              client.list<ApprovalDecision>(
                'approval_request_decisions',
                `?request_id=in.(${inList})` +
                  `&select=${DECISION_SELECT}&order=created_at.asc`,
              ),
            )
          ).sort((a, b) => a.created_at.localeCompare(b.created_at))
        : []

      return buildIndex(requests, decisions)
    },
    enabled: ids.length > 0,
    staleTime: 15_000,
  })
}
