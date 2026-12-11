export const BATCHABLE_READ_RPCS: ReadonlySet<string> = new Set([
  'audit_events',
  'inbox_needs_action_counts',
  'my_profile',
  'record_comments',
  'record_gates',
  'record_results',
  'record_series',
  'reporting_columns',
  'reporting_models',
  'study_results',
  'workspace_member_photos',
  'workspace_members_list',
])

export function isBatchableRead(
  method: string | undefined,
  path: string,
): boolean {
  const verb = method ?? 'GET'

  if (verb === 'GET') return true

  if (verb !== 'POST') return false
  const match = /^\/rpc\/([a-z0-9_]+)(?:\?.*)?$/.exec(path)

  return match !== null && BATCHABLE_READ_RPCS.has(match[1])
}
