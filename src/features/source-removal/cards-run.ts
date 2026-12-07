import { runRpcAction } from '#/lib/assistant-admin-cards'
import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import { SOURCE_REMOVAL_RPC } from './cards'
import type { SourceRemovalAction } from './cards'

export function runSourceRemovalAction(
  client: Pick<DataClient, 'rpc'>,
  action: SourceRemovalAction,
): Promise<FeatureActionResult | undefined> {
  return runRpcAction(client, SOURCE_REMOVAL_RPC, action)
}
