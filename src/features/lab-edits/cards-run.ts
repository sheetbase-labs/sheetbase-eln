import { runRpcCard } from '#/lib/assistant-call-cards'
import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import { LAB_EDITS_CARDS } from './cards'
import type { LabEditsAction } from './cards'

export async function runLabEditsAction(
  client: Pick<DataClient, 'rpc'>,
  action: LabEditsAction,
): Promise<FeatureActionResult | undefined> {
  return runRpcCard(client, LAB_EDITS_CARDS, action)
}
