import type { DataClient } from '#/lib/data-client'
import { applyLabSetup, resultNote } from '#/lib/setup-file'

import type { FeatureActionResult } from '../define'
import type { LabSetupAction } from './cards'

export async function runLabSetupAction(
  client: DataClient,
  action: LabSetupAction,
): Promise<FeatureActionResult | undefined> {
  const result = await applyLabSetup(client, action.setup, {})

  if (result.counts.failed > 0 && result.counts.created === 0) {
    const failed = result.items.find((item) => item.status === 'failed')

    throw new Error(failed?.message ?? 'The import failed.')
  }

  return {
    openHref: '/settings/lab/setup-file',
    note: resultNote(result),
  }
}
