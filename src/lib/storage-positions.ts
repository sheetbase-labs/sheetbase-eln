import type { DataClient } from '#/lib/data-client'
import {
  fetchStorageTree,
  formatNodePath,
  isArchived,
  nodePath,
} from '#/lib/storage-locations'
import type { StorageNode, StorageTree } from '#/lib/storage-locations'

export type PositionStatus =
  'available' | 'occupied' | 'quarantined' | 'missing'

export interface BoxChoice {
  id: string
  name: string
  code: string | null
  rows: number
  cols: number
  held: number
  free: number

  above: string[]

  path: string
}

export interface PositionCell {
  id: string
  boxId: string
  rowIndex: number
  colIndex: number

  label: string
  status: PositionStatus
  occupant: { id: string; identifier: string; title: string | null } | null
}

export type PlaceChoice =
  | { kind: 'position'; position: PositionCell; box: BoxChoice }
  | { kind: 'text'; text: string }

export type PositionChoice = Extract<PlaceChoice, { kind: 'position' }>

export function describePlace(choice: PlaceChoice | null): string {
  if (!choice) return ''

  if (choice.kind === 'text') return choice.text.trim()

  return [...choice.box.above, choice.box.name, choice.position.label].join(
    ' / ',
  )
}

export function rowLetter(rowIndex: number): string {
  return String.fromCharCode(65 + rowIndex)
}

export function boxChoices(tree: StorageTree): BoxChoice[] {
  return tree.nodes
    .filter(
      (node): node is StorageNode & { rows: number; cols: number } =>
        node.level === 'box' &&
        !isArchived(tree, node) &&
        node.rows !== null &&
        node.cols !== null,
    )
    .map((node) => {
      const names = nodePath(tree, node)

      return {
        id: node.id,
        name: node.name,
        code: node.code,
        rows: node.rows,
        cols: node.cols,
        held: node.held,
        free: Math.max(0, node.rows * node.cols - node.held),
        above: names.slice(0, -1),
        path: formatNodePath(tree, node),
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
}

export async function fetchBoxChoices(
  client: DataClient,
): Promise<BoxChoice[]> {
  return boxChoices(await fetchStorageTree(client, { occupancy: true }))
}

interface PositionRow {
  id: string
  box_id: string
  row_index: number
  col_index: number
  label: string
  status: PositionStatus
  occupied_record_id: string | null
}

export async function fetchBoxPositions(
  client: DataClient,
  boxId: string,
): Promise<PositionCell[]> {
  const rows = await client.list<PositionRow>(
    'storage_positions',
    `?box_id=eq.${boxId}&select=id,box_id,row_index,col_index,label,status,occupied_record_id&order=row_index,col_index&limit=1000`,
  )

  const ids = rows
    .map((row) => row.occupied_record_id)
    .filter((id): id is string => Boolean(id))

  const people = new Map<string, { identifier: string; title: string | null }>()

  if (ids.length) {
    const records = await client.list<{
      id: string
      identifier: string
      title: string | null
    }>('records', `?id=in.(${ids.join(',')})&select=id,identifier,title`)

    for (const record of records) people.set(record.id, record)
  }

  return rows.map((row) => {
    const held = row.occupied_record_id
      ? people.get(row.occupied_record_id)
      : undefined

    return {
      id: row.id,
      boxId: row.box_id,
      rowIndex: row.row_index,
      colIndex: row.col_index,
      label: row.label,
      status: row.status,
      occupant: row.occupied_record_id
        ? {
            id: row.occupied_record_id,
            identifier: held?.identifier ?? '…',
            title: held?.title ?? null,
          }
        : null,
    }
  })
}

export function firstFreePosition(
  cells: readonly PositionCell[],
): PositionCell | null {
  return (
    [...cells]
      .sort((a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex)
      .find((cell) => cell.status === 'available') ?? null
  )
}

export function freePositions(
  cells: readonly PositionCell[],
  count: number,
): PositionCell[] {
  return [...cells]
    .sort((a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex)
    .filter((cell) => cell.status === 'available')
    .slice(0, count)
}

export interface PositionMoveInput {
  recordId: string
  positionId: string
  expectedMetadataVersion: number
  notes?: string
}

export async function moveSampleToPosition(
  client: DataClient,
  input: PositionMoveInput,
): Promise<{ id: string; metadata_version: number }> {
  return client.rpc<{ id: string; metadata_version: number }>(
    'move_sample_to_position',
    {
      p_record_id: input.recordId,
      p_to_position_id: input.positionId,
      p_expected_metadata_version: input.expectedMetadataVersion,
      p_notes: input.notes ?? null,
    },
  )
}

export async function matchSampleLocations(
  client: DataClient,
  workspaceId: string,
): Promise<{ matched: number; unmatched: number }> {
  return client.rpc<{ matched: number; unmatched: number }>(
    'match_sample_locations',
    { p_workspace_id: workspaceId },
  )
}

export const positionKeys = {
  boxes: ['storage-positions', 'boxes'] as const,
  box: (boxId: string) => ['storage-positions', 'box', boxId] as const,
}

export async function fetchSamplePosition(
  client: DataClient,
  recordId: string,
): Promise<{ id: string; boxId: string } | null> {
  const rows = await client.list<{ id: string; box_id: string }>(
    'storage_positions',
    `?occupied_record_id=eq.${recordId}&select=id,box_id&limit=1`,
  )

  return rows[0] ? { id: rows[0].id, boxId: rows[0].box_id } : null
}

export type SettablePositionStatus = Exclude<PositionStatus, 'occupied'>

export async function setPositionStatus(
  client: DataClient,
  input: { positionId: string; status: SettablePositionStatus; notes?: string },
): Promise<void> {
  await client.rpc<unknown>('set_position_status', {
    p_position_id: input.positionId,
    p_status: input.status,
    p_notes: input.notes ?? null,
  })
}

export async function removeSampleFromPosition(
  client: DataClient,
  input: { recordId: string; notes?: string },
): Promise<void> {
  const rows = await client.list<{ metadata_version: number }>(
    'records',
    `?id=eq.${input.recordId}&select=metadata_version&limit=1`,
  )

  const found = rows.at(0)

  if (!found) throw new Error('Sample not found')
  const version = found.metadata_version

  await client.rpc<unknown>('remove_sample_from_position', {
    p_record_id: input.recordId,
    p_expected_metadata_version: version,
    p_notes: input.notes ?? null,
  })
}
