import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'

import type { FeatureActionResult } from '../define'
import type { ClusterSettings, PipelineConnectionAction } from './cards'

const PAGE = '/settings/workspace/integrations'

function clusterSettingsJson(settings: ClusterSettings): JsonObject {
  const queues = settings.queues.map((queue) => {
    const row: JsonObject = { name: queue.name }

    if (queue.maxMinutes !== undefined) row.maxMinutes = queue.maxMinutes

    return row
  })

  const json: JsonObject = {
    scheduler: settings.scheduler,
    user: settings.user,
    queues,
  }

  if (settings.callbackUrl !== undefined)
    json.callbackUrl = settings.callbackUrl

  return json
}

export async function runPipelineConnectionAction(
  client: DataClient,
  action: PipelineConnectionAction,
): Promise<FeatureActionResult | undefined> {
  switch (action.kind) {
    case 'pipeline_connection.add': {
      const args: JsonObject = {
        p_workspace_id: action.workspaceId,
        p_key: action.key,
        p_name: action.name,
        p_base_url: action.baseUrl,
        p_description: action.description,
        p_kind: action.connectionKind,
      }

      if (action.settings !== null)
        args.p_settings = clusterSettingsJson(action.settings)

      await client.rpc('create_pipeline_connection', args)

      return { openHref: PAGE }
    }

    case 'pipeline_connection.change': {
      const args: JsonObject = {
        p_workspace_id: action.workspaceId,
        p_connection_id: action.connectionId,
        p_name: action.name,
        p_base_url: action.baseUrl,
        p_status: action.status,
      }

      if (action.settings !== null)
        args.p_settings = clusterSettingsJson(action.settings)

      await client.rpc('update_pipeline_connection', args)

      return { openHref: PAGE }
    }

    case 'pipeline_connection.remove':
      await client.rpc('delete_pipeline_connection', {
        p_workspace_id: action.workspaceId,
        p_connection_id: action.connectionId,
      })

      return { openHref: PAGE }
  }
}
