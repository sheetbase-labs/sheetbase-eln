import { db } from '#/db/client.server'

import { getInboxCounts } from '#/lib/work-items/inbox-counts.server'

export interface ShellCounts {
  inbox?: string | null
  datasets?: string
  pipelines?: string
}

export async function getShellCounts(
  workspaceId: string,
  userId: string,
): Promise<ShellCounts> {
  const client = db.$client

  const [inbox, flags, failed] = await Promise.all([
    getInboxCounts(workspaceId, userId, client),
    client.query<{ n: string }>(
      `select count(distinct f.dataset_id)::int as n
         from api.dataset_value_flags f
         join api.datasets d on d.id = f.dataset_id
        where f.workspace_id = $1 and f.cleared_at is null
          and d.archived_at is null`,
      [workspaceId],
    ),
    client.query<{ n: string }>(
      `select count(*)::int as n from (
         select distinct on (d.id) r.status
           from api.pipeline_definitions d
           join api.pipeline_definition_versions v on v.definition_id = d.id
           join api.pipeline_runs r on r.definition_version_id = v.id
          where d.workspace_id = $1
          order by d.id, r.started_at desc nulls last
       ) t where t.status = 'failed'`,
      [workspaceId],
    ),
  ])

  const num = (q: { rows: { n: string }[] }) => Number(q.rows[0]?.n ?? 0)
  const flagCount = num(flags)
  const failedCount = num(failed)

  const counts: ShellCounts = {}

  if (inbox === null) counts.inbox = null
  else if (inbox.total > 0) counts.inbox = String(inbox.total)

  if (flagCount > 0)
    counts.datasets = `${flagCount} ${flagCount === 1 ? 'error' : 'errors'}`

  if (failedCount > 0) counts.pipelines = `${failedCount} failed`

  return counts
}
