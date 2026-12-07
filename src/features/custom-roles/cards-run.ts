import { runRpcAction } from '#/lib/assistant-admin-cards'
import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import { CUSTOM_ROLES_RPC } from './cards'
import type { CustomRolesAction } from './cards'

export function runCustomRolesAction(
  client: Pick<DataClient, 'rpc'>,
  action: CustomRolesAction,
): Promise<FeatureActionResult | undefined> {
  return runRpcAction(client, CUSTOM_ROLES_RPC, action)
}
