import type { DataClient } from '#/lib/data-client'
import { toBlock } from '#/lib/notebook-data'
import type { BlockWire, NotebookBlock } from '#/lib/notebook-data'
import { PAYLOAD_SCHEMA_VERSION } from '#/lib/blocks/schema-version'
import { isCanonicalSheetBlock } from '#/lib/sheet-block'

export interface UpdateBlockArgs {
  blockId: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the caller owns the block payload it writes; this helper only passes its JSONB through to update_block_payload.
  payload: Record<string, unknown>
  expectedVersion: number
  payloadSchemaVersion?: number
}

export async function restoreRecord(
  client: DataClient,
  recordId: string,
  expectedMetadataVersion: number,
): Promise<void> {
  await client.rpc('restore_record', {
    p_record_id: recordId,
    p_expected_metadata_version: expectedMetadataVersion,
  })
}

export async function updateBlockPayload(
  client: DataClient,
  args: UpdateBlockArgs,
): Promise<NotebookBlock> {
  const row = await client.rpc<BlockWire>('update_block_payload', {
    p_block_id: args.blockId,
    p_payload: args.payload,
    p_expected_version: args.expectedVersion,
    p_payload_schema_version:
      args.payloadSchemaVersion ?? PAYLOAD_SCHEMA_VERSION,
  })

  return toBlock(row)
}

export interface InsertBlockArgs {
  recordId: string
  type: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the caller owns the block payload it writes; this helper only passes its JSONB through to insert_block.
  payload: Record<string, unknown>

  afterBlockId?: string

  beforeBlockId?: string

  expectedStructureVersion?: number
  payloadSchemaVersion?: number
}

export interface BlockOrderEntry {
  id: string
  order: number
}

export interface InsertBlockResult {
  block: NotebookBlock
  structureVersion: number

  rebalanced?: boolean

  order?: BlockOrderEntry[]
}

export async function insertBlock(
  client: DataClient,
  args: InsertBlockArgs,
): Promise<InsertBlockResult> {
  const res = await client.rpc<{
    block: BlockWire
    structure_version: number
    rebalanced?: boolean
    order?: BlockOrderEntry[]
  }>('insert_block', {
    p_record_id: args.recordId,
    p_type: args.type,
    p_payload: args.payload,
    p_payload_schema_version:
      args.payloadSchemaVersion ?? PAYLOAD_SCHEMA_VERSION,
    p_after_block_id: args.afterBlockId ?? null,
    p_before_block_id: args.beforeBlockId ?? null,
    p_expected_structure_version: args.expectedStructureVersion ?? null,
  })

  return {
    block: toBlock(res.block),
    structureVersion: res.structure_version,
    rebalanced: res.rebalanced,
    order: res.order,
  }
}

export async function insertSheetInstanceBlock(
  client: DataClient,
  args: Pick<
    InsertBlockArgs,
    'recordId' | 'afterBlockId' | 'expectedStructureVersion'
  > & { instanceId?: string | null },
): Promise<InsertBlockResult & { instanceId: string }> {
  const res = await client.rpc<{
    block: BlockWire
    instance: { id: string }
    structure_version: number
  }>('insert_sheet_instance_block', {
    p_record_id: args.recordId,
    p_after_block_id: args.afterBlockId ?? null,
    p_expected_structure_version: args.expectedStructureVersion ?? null,
    p_instance_id: args.instanceId ?? null,
  })

  return {
    block: toBlock(res.block),
    instanceId: res.instance.id,
    structureVersion: res.structure_version,
  }
}

export interface DuplicateBlockArgs {
  block: NotebookBlock
  expectedStructureVersion: number
}

export async function duplicateBlock(
  client: DataClient,
  args: DuplicateBlockArgs,
): Promise<InsertBlockResult> {
  if (
    args.block.type === 'sheet' &&
    isCanonicalSheetBlock(args.block.payload)
  ) {
    const res = await client.rpc<{
      block: BlockWire
      instance: { id: string }
      structure_version: number
    }>('duplicate_sheet_instance_block', {
      p_block_id: args.block.id,
      p_expected_structure_version: args.expectedStructureVersion,
    })

    return {
      block: toBlock(res.block),
      structureVersion: res.structure_version,
    }
  }

  return insertBlock(client, {
    recordId: args.block.recordId,
    type: args.block.type,
    payload: args.block.payload,
    afterBlockId: args.block.id,
    expectedStructureVersion: args.expectedStructureVersion,
    payloadSchemaVersion: args.block.payloadSchemaVersion,
  })
}

export interface DeleteBlockResult {
  structureVersion: number
  order: Array<{ id: string; order: number }>
}

export async function deleteBlock(
  client: DataClient,
  args: { blockId: string; expectedStructureVersion?: number },
): Promise<DeleteBlockResult> {
  const res = await client.rpc<{
    structure_version: number
    order: Array<{ id: string; order: number }>
  }>('delete_block', {
    p_block_id: args.blockId,
    p_expected_structure_version: args.expectedStructureVersion ?? null,
  })

  return {
    structureVersion: res.structure_version,
    order: res.order,
  }
}

export interface MoveBlockArgs {
  blockId: string

  afterBlockId?: string | null

  beforeBlockId?: string | null
  expectedStructureVersion?: number
}

export interface MoveBlockResult {
  block: NotebookBlock
  structureVersion: number
  rebalanced: boolean
  order: Array<{ id: string; order: number }>
}

export async function moveBlock(
  client: DataClient,
  args: MoveBlockArgs,
): Promise<MoveBlockResult> {
  const res = await client.rpc<{
    block: BlockWire
    structure_version: number
    rebalanced: boolean
    order: Array<{ id: string; order: number }>
  }>('move_block', {
    p_block_id: args.blockId,
    p_after_block_id: args.afterBlockId ?? null,
    p_before_block_id: args.beforeBlockId ?? null,
    p_expected_structure_version: args.expectedStructureVersion ?? null,
  })

  return {
    block: toBlock(res.block),
    structureVersion: res.structure_version,
    rebalanced: res.rebalanced,
    order: res.order,
  }
}
