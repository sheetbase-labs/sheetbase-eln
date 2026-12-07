import { runRpcAction } from '#/lib/assistant-admin-cards'
import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import { PEOPLE_EDITS_RPC } from './cards'
import type { PeopleEditsAction } from './cards'

export function runPeopleEditsAction(
  client: Pick<DataClient, 'rpc'>,
  action: PeopleEditsAction,
): Promise<FeatureActionResult | undefined> {
  return runRpcAction(client, PEOPLE_EDITS_RPC, action)
}
