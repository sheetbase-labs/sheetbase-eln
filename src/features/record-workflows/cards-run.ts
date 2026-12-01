import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import type { RecordWorkflowAction } from './cards'

/** Runs the card in the person's own session, so their access applies. */
export async function runRecordWorkflowAction(
  client: Pick<DataClient, 'rpc'>,
  action: RecordWorkflowAction,
): Promise<FeatureActionResult | undefined> {
  await client.rpc('move_record', {
    p_record_id: action.recordId,
    p_to_status: action.status,
    p_expected_metadata_version: action.expectedMetadataVersion,
    p_reason: action.reason,
  })

  return { openHref: `/records/${action.recordId}` }
}
