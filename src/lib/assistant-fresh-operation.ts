import type { AgentOperation } from '#/lib/agent-operations'
import type { DataClient } from '#/lib/data-client'

export async function withCurrentStructureVersion(
  client: Pick<DataClient, 'list'>,
  operation: AgentOperation,
): Promise<AgentOperation> {
  if (operation.kind !== 'notebook_block.insert') return operation

  const rows = await client.list<{ structure_version?: number }>(
    'records',
    `?id=eq.${operation.recordId}&select=structure_version`,
  )

  const current = rows[0]?.structure_version

  if (current === undefined) return operation

  return { ...operation, expectedRevision: Number(current) }
}
