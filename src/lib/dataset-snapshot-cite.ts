import type { DataClient } from './data-client'
import { fetchRecord } from './notebook-data'
import { insertBlock } from './notebook-mutations'
import { isDuplicateLinkError } from './scientific-records'

export interface CiteSnapshotInput {
  recordId: string
  datasetId: string

  datasetIdentifier: string
  datasetName: string
  versionId: string
  versionLabel: string
  contentHash: string | null
}

export function snapshotCitationLabel(
  input: Pick<CiteSnapshotInput, 'datasetName' | 'versionLabel'>,
): string {
  return `${input.datasetName} · snapshot ${input.versionLabel}`
}

export async function citeSnapshotInNotebook(
  client: DataClient,
  input: CiteSnapshotInput,
): Promise<{ blockId: string }> {
  const record = await fetchRecord(client, input.recordId)

  const inserted = await insertBlock(client, {
    recordId: input.recordId,
    type: 'linked_record',
    payload: {
      targetKind: 'dataset',
      targetIdentifier: input.datasetIdentifier,
      targetId: input.datasetId,
      linkType: 'dataset',
      label: snapshotCitationLabel(input),
      datasetVersionId: input.versionId,
      datasetVersionHash: input.contentHash,
    },
    expectedStructureVersion: record?.structureVersion,
  })

  try {
    await client.rpc('create_record_link', {
      p_source_record_id: input.recordId,
      p_target_kind: 'dataset',
      p_target_identifier: input.datasetIdentifier,
      p_link_type: 'dataset',
      p_target_record_id: null,
    })
  } catch (error) {
    if (!isDuplicateLinkError(error)) throw error
  }

  return { blockId: inserted.block.id }
}
