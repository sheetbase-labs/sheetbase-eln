import type { Client } from 'pg'

export async function publishPipelineVersion(
  client: Client,
  workspaceId: string,
  versionId: string,
  decider: Client = client,
): Promise<void> {
  const request = await client.query<{ id: string }>(
    'select id from api.request_pipeline_publish($1::uuid, $2::uuid, $3::text)',
    [workspaceId, versionId, 'Publish for the test'],
  )

  await decider.query('select * from api.approve_approval_request($1::uuid)', [
    request.rows[0].id,
  ])
}
