import type { DataClient } from '#/lib/data-client'
import {
  applyLabSetup,
  resultNote,
  submitSetupDrafts,
  submitNote,
} from '#/lib/setup-file'

import type { FeatureActionResult } from '../define'
import type { LabSetupAction } from './cards'

export async function runLabSetupAction(
  client: DataClient,
  action: LabSetupAction,
): Promise<FeatureActionResult | undefined> {
  if (action.kind === 'lab_setup.submit') {
    const sent = await submitSetupDrafts(client)

    return { openHref: '/settings/models', note: submitNote(sent) }
  }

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
