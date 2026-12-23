import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'

import type { FeatureActionResult } from '../define'
import type { DataCheckAction } from './cards'

const PAGE = '/settings/lab/data-check'

export async function runDataCheckAction(
  client: DataClient,
  action: DataCheckAction,
): Promise<FeatureActionResult | undefined> {
  switch (action.kind) {
    case 'data_check.fix':
      await client.rpc('apply_data_check_fix', fixArgs(action))

      return { openHref: PAGE }
    case 'data_check.undo':
      await client.rpc('undo_data_check_fix', { p_fix_id: action.fixId })

      return { openHref: PAGE }
    case 'data_check.dismiss':
      await client.rpc('dismiss_data_check', {
        p_check: action.check,
        p_subject_id: action.fieldId,
      })

      return { openHref: PAGE }
    case 'data_check.restore':
      await client.rpc('restore_data_check', {
        p_check: action.check,
        p_subject_id: action.fieldId,
      })

      return { openHref: PAGE }
  }
}

function fixArgs(action: Extract<DataCheckAction, { kind: 'data_check.fix' }>) {
  const args: JsonObject = {
    p_check: action.check,
    p_subject_id: action.fieldId,
  }

  if (action.value) args.p_value = action.value

  return args
}
