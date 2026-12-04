export interface WorkItemIdentity {
  kind: string
  state: string
  recordId: string | null
  identifier: string | null
  title: string | null
  sourceId?: string | null
}

export type InboxTab = 'needs-action' | 'following' | 'done-today'

export type WorkItemType =
  | 'reviews'
  | 'data'
  | 'runs'
  | 'materials'
  | 'lab'
  | 'admin'
  | 'agents'
  | 'following'

export function itemKey(item: WorkItemIdentity): string {
  return `${item.kind}:${item.sourceId ?? item.recordId ?? item.identifier ?? item.title ?? 'Untitled'}`
}

const REVIEW_KINDS: ReadonlySet<string> = new Set([
  'review_requested',
  'witness_requested',
  'review_returned',
  'approval_unsigned',
  'witness_signed',
])

export function workItemType(kind: string): WorkItemType {
  if (REVIEW_KINDS.has(kind)) return 'reviews'

  if (kind === 'data_issue' || kind === 'cell_conflict') return 'data'

  if (kind === 'run_failed' || kind === 'run_waiting') return 'runs'

  if (
    kind === 'material_expiring' ||
    kind === 'reorder_requested' ||
    kind === 'reorder_incoming'
  )
    return 'materials'

  if (
    kind === 'sample_awaiting_release' ||
    kind === 'sample_hold_exceeded' ||
    kind === 'calibration_overdue' ||
    kind === 'qualification_granted' ||
    kind === 'request_submitted' ||
    kind === 'request_update' ||
    kind === 'shipment_incoming' ||
    kind === 'watcher_finding' ||
    kind === 'qc_violation' ||
    kind === 'plugin_note' ||
    kind === 'pipeline_item'
  )
    return 'lab'

  if (
    kind === 'access_requested' ||
    kind === 'access_decided' ||
    kind === 'invitation_accepted' ||
    kind === 'verification_requested' ||
    kind === 'verification_granted' ||
    kind === 'qualification_requested'
  )
    return 'admin'

  if (kind === 'agent_proposal' || kind === 'agent_action_request')
    return 'agents'

  return 'following'
}

export function itemTab(
  item: WorkItemIdentity,
  seen: ReadonlySet<string>,
): InboxTab {
  if (item.state === 'following' || item.kind === 'following')
    return 'following'

  if (seen.has(itemKey(item)) || item.state === 'done_today')
    return 'done-today'

  return 'needs-action'
}

export function needsAction(
  item: WorkItemIdentity,
  seen: ReadonlySet<string>,
): boolean {
  return itemTab(item, seen) === 'needs-action'
}

export interface InboxCounts {
  total: number

  reviews: number
}
