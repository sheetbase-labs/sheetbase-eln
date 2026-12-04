import type { DataClient } from '#/lib/data-client'
import type { PipelineRemoteAction } from './cards'
import type { FeatureActionResult } from '../define'

export async function runPipelineRemoteAction(
  client: DataClient,
  action: PipelineRemoteAction,
): Promise<FeatureActionResult | undefined> {
  await client.rpc('set_pipeline_lakehouse_sql', {
    p_workspace_id: action.workspaceId,
    p_enabled: action.enabled,
  })

  return { openHref: '/settings/workspace/open-data' }
}
