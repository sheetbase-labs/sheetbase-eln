import { DataClientError } from '#/lib/data-client'
import { statusIsIn } from '#/lib/workflow-words'
import type { DataClient } from '#/lib/data-client'
import { EMPTY_RICH_TEXT_PAYLOAD, PAYLOAD_SCHEMA_VERSION } from '#/lib/blocks'
import { fetchPartsForRecord } from '#/lib/experiment-parts'
import type { ExperimentPart } from '#/lib/experiment-parts'
import { fetchBlocksForRecord, toRecord } from '#/lib/notebook-data'
import type { BlockWire, NotebookRecord, RecordWire } from '#/lib/notebook-data'
import { pipelineJsonValueSchema } from '#/lib/pipelines/types'
import {
  applyExperimentSetup,
  insertPinnedProtocol,
} from '#/lib/notebook-create'

async function currentMetadataVersion(
  client: DataClient,
  recordId: string,
): Promise<number> {
  const rows = await client.list<{ metadata_version: number }>(
    'records',
    `?id=eq.${encodeURIComponent(recordId)}&select=metadata_version&limit=1`,
  )

  const version = rows.at(0)?.metadata_version

  if (version === undefined)
    throw new Error('This experiment is not available.')

  return Number(version)
}

const startsInFlight = new Map<string, Promise<void>>()

// Start and Submit both start a draft. One that arrives while the other's call
// is still running joins it instead of asking again.
export function startExperimentRecord(
  client: DataClient,
  input: {
    recordId: string
    protocolVersionId?: string | null
    reason?: string
    // The version the person acted on, when the screen knows it.
    expectedMetadataVersion?: number
  },
): Promise<void> {
  const running = startsInFlight.get(input.recordId)

  if (running) return running

  const started = startDraftExperiment(client, input).finally(() => {
    startsInFlight.delete(input.recordId)
  })

  startsInFlight.set(input.recordId, started)

  return started
}

async function startDraftExperiment(
  client: DataClient,
  input: {
    recordId: string
    protocolVersionId?: string | null
    reason?: string
    expectedMetadataVersion?: number
  },
): Promise<void> {
  const rows = await client.list<{ metadata_version: number }>(
    'records',
    `?id=eq.${encodeURIComponent(input.recordId)}&select=metadata_version&limit=1`,
  )

  const current = rows.at(0)

  if (!current) throw new Error('This experiment is not available.')

  try {
    await client.rpc('start_experiment', {
      p_record_id: input.recordId,
      p_expected_metadata_version:
        input.expectedMetadataVersion ?? Number(current.metadata_version),
      p_protocol_version_id: input.protocolVersionId || null,
      p_reason: input.reason?.trim() || 'Started from the experiment page',
    })
  } catch (error) {
    // Start, then Submit, on a page that has not caught up yet asks to start
    // an experiment that is already running. The server says so (SB109) for
    // whatever the lab calls its first status; there is nothing left to do.
    if (error instanceof DataClientError && error.code === 'SB109') return

    // The data proxy reports that refusal by category ("validation_error"),
    // not by its database code, so ask the server where the experiment is
    // now: if it is no longer a draft, someone (often this page's own
    // earlier Start) already started it.
    if (error instanceof DataClientError && (await hasStarted(client, input)))
      return

    throw error
  }
}

async function hasStarted(
  client: DataClient,
  input: { recordId: string },
): Promise<boolean> {
  const rows = await client
    .list<{ status: string }>(
      'records',
      `?id=eq.${encodeURIComponent(input.recordId)}&select=status&limit=1`,
    )
    .catch(() => [])

  const status = rows.at(0)?.status

  return (
    status !== undefined &&
    !statusIsIn('experiment', status, 'not_started', ['draft'])
  )
}

export async function setExperimentStatus(
  client: DataClient,
  input: {
    recordId: string

    status: string
    reason: string
    expectedMetadataVersion?: number
  },
): Promise<void> {
  await client.rpc('set_experiment_status', {
    p_record_id: input.recordId,
    p_expected_metadata_version:
      input.expectedMetadataVersion ??
      (await currentMetadataVersion(client, input.recordId)),
    p_status: input.status,
    p_reason: input.reason.trim(),
  })
}

export async function archiveExperiment(
  client: DataClient,
  recordId: string,
  expectedMetadataVersion?: number,
): Promise<void> {
  await client.rpc('archive_record', {
    p_record_id: recordId,
    p_expected_metadata_version:
      expectedMetadataVersion ??
      (await currentMetadataVersion(client, recordId)),
  })
}

export async function restoreExperiment(
  client: DataClient,
  recordId: string,
  expectedMetadataVersion?: number,
): Promise<void> {
  await client.rpc('restore_record', {
    p_record_id: recordId,
    p_expected_metadata_version:
      expectedMetadataVersion ??
      (await currentMetadataVersion(client, recordId)),
  })
}

export async function deleteExperimentDraft(
  client: DataClient,
  recordId: string,
): Promise<void> {
  await client.rpc('delete_experiment_draft', { p_record_id: recordId })
}

export async function moveExperimentToProject(
  client: DataClient,
  input: {
    recordId: string
    projectId: string
    expectedMetadataVersion?: number
  },
): Promise<void> {
  await client.rpc('move_record_to_project', {
    p_record_id: input.recordId,
    p_project_id: input.projectId,
    p_expected_metadata_version:
      input.expectedMetadataVersion ??
      (await currentMetadataVersion(client, input.recordId)),
  })
}

const STRUCTURE_BLOCK_TYPES = new Set(['rich_text', 'callout', 'checklist'])

interface BlockForRun {
  partId?: string | null
  type: string
  payload: BlockWire['payload']
  payloadSchemaVersion: number
  order: number
}

function startUnchecked(payload: BlockWire['payload']): BlockWire['payload'] {
  const items = payload.items

  if (!Array.isArray(items)) return payload

  return {
    ...payload,
    items: items.map((item) => Object.assign({}, item, { checked: false })),
  }
}

export function blocksForNewRun(blocks: BlockForRun[]) {
  const kept = [...blocks]
    .filter((block) => STRUCTURE_BLOCK_TYPES.has(block.type))
    .sort((a, b) => a.order - b.order)
    .map((block, index) => ({
      type: block.type,
      payload:
        block.type === 'checklist'
          ? startUnchecked(block.payload)
          : block.payload,
      payload_schema_version: block.payloadSchemaVersion,
      order: index + 1,
    }))

  return kept.length > 0
    ? kept
    : [
        {
          type: 'rich_text',
          payload: EMPTY_RICH_TEXT_PAYLOAD,
          payload_schema_version: PAYLOAD_SCHEMA_VERSION,
          order: 1,
        },
      ]
}

export function partsForNewRun(
  blocks: BlockForRun[],
  parts: readonly Pick<ExperimentPart, 'id' | 'title' | 'dayOffset'>[],
  newBlockIds: readonly string[],
) {
  const kept = [...blocks]
    .filter((block) => STRUCTURE_BLOCK_TYPES.has(block.type))
    .sort((a, b) => a.order - b.order)

  const points: {
    title: string
    first_block_id: string
    day_offset: number
  }[] = []

  const firstBlockFor = new Map<string, string>()

  kept.forEach((block, index) => {
    const blockId = newBlockIds[index]

    if (block.partId && blockId && !firstBlockFor.has(block.partId)) {
      firstBlockFor.set(block.partId, blockId)
    }
  })

  for (const part of parts) {
    const firstBlockId = firstBlockFor.get(part.id)

    if (!firstBlockId) continue
    points.push({
      title: part.title,
      first_block_id: firstBlockId,
      day_offset: part.dayOffset,
    })
  }

  return points
}

export async function createNewRun(
  client: DataClient,
  input: {
    source: Pick<
      NotebookRecord,
      'id' | 'projectId' | 'identifier' | 'title' | 'tags'
    >
    title: string

    startOnProtocolVersionId?: string | null
  },
): Promise<NotebookRecord> {
  const { source } = input

  if (!source.projectId) {
    throw new Error(
      'This experiment is not in a project, so it cannot be repeated.',
    )
  }

  const blocks = await fetchBlocksForRecord(client, source.id)

  const result = await client.rpc<{ record: RecordWire; blocks: BlockWire[] }>(
    'create_record_with_blocks',
    {
      p_project_id: source.projectId,
      p_kind: 'experiment',
      p_title: input.title.trim() || `${source.title} (run 2)`,
      p_status: 'draft',
      p_tags: source.tags,
      p_blocks: pipelineJsonValueSchema.parse(blocksForNewRun(blocks)),
      p_properties: {},
    },
  )

  const record = toRecord(result.record)

  const sourceParts = await fetchPartsForRecord(client, source.id)

  if (sourceParts.length > 0) {
    const newBlockIds = [...result.blocks]
      .sort((a, b) => a.order - b.order)
      .map((block) => block.id)

    const points = partsForNewRun(blocks, sourceParts, newBlockIds)

    if (points.length > 0) {
      await client.rpc('split_record_into_parts', {
        p_record_id: record.id,
        p_parts: points,
      })
    }
  }

  const sourceRow = (
    await client.list<{
      reviewer_user_id: string | null
      planned_end: string | null
    }>(
      'records',
      `?id=eq.${source.id}&select=reviewer_user_id,planned_end&limit=1`,
    )
  ).at(0)

  if (sourceRow?.reviewer_user_id) {
    await client.rpc('set_experiment_fields', {
      p_record_id: record.id,
      p_reviewer_user_id: sourceRow.reviewer_user_id,
      p_planned_end: null,
    })
  }

  const protocolLink = (
    await client.list<{ target_record_id: string | null }>(
      'record_links',
      `?source_record_id=eq.${source.id}&link_type=eq.protocol&select=target_record_id&limit=1`,
    )
  ).at(0)

  if (protocolLink?.target_record_id) {
    await applyExperimentSetup(client, record.id, {
      protocolRecordId: protocolLink.target_record_id,
    })
    await insertPinnedProtocol(client, record.id, protocolLink.target_record_id)
  }

  await client.rpc('create_record_link', {
    p_source_record_id: record.id,
    p_target_kind: 'experiment',
    p_target_identifier: source.identifier,
    p_link_type: 'follows',
    p_target_record_id: source.id,
    p_label: null,
  })

  if (input.startOnProtocolVersionId !== undefined) {
    await startExperimentRecord(client, {
      recordId: record.id,
      protocolVersionId: input.startOnProtocolVersionId,
      reason: `New run of ${source.identifier}`,
    })
  }

  return record
}
