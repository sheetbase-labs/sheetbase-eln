import { runRpcCard } from '#/lib/assistant-call-cards'
import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import { AUTOMATION_ADMIN_CARDS } from './cards'
import type { AutomationAdminAction } from './cards'

export async function runAutomationAdminAction(
  client: Pick<DataClient, 'rpc'>,
  action: AutomationAdminAction,
): Promise<FeatureActionResult | undefined> {
  return runRpcCard(client, AUTOMATION_ADMIN_CARDS, action)
}
