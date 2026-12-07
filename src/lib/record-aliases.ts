import type { DataClient } from '#/lib/data-client'

export const aliasKeys = {
  record: (recordId: string) => ['record-aliases', recordId] as const,
}

export async function fetchRecordAliases(
  client: DataClient,
  recordId: string,
): Promise<string[]> {
  const rows = await client.list<{ alias: string }>(
    'record_aliases',
    `?record_id=eq.${recordId}&select=alias&order=created_at.asc&limit=200`,
  )

  return rows.map((row) => row.alias)
}

export async function addRecordAlias(
  client: DataClient,
  recordId: string,
  alias: string,
): Promise<void> {
  await client.rpc<unknown>('add_record_alias', {
    p_record_id: recordId,
    p_alias: alias.trim(),
  })
}

export async function removeRecordAlias(
  client: DataClient,
  recordId: string,
  alias: string,
): Promise<void> {
  await client.rpc<unknown>('remove_record_alias', {
    p_record_id: recordId,
    p_alias: alias,
  })
}
