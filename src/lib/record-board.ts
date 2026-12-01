/**
 * The board of a kind of record: its workflow's statuses as columns, grouped
 * by category, and what a move to a column needs.
 *
 * The database keeps every rule (`api.move_record`). This module only reads
 * the same rules ahead of time, so the board can say why a drop would be
 * refused, or ask for a reason, before it calls.
 */
import type { DataClient } from '#/lib/data-client'
import {
  builtInMoveAllowed,
  groupStatuses,
  movesBackwards,
  moveRecord,
  statusCategory,
  STATUS_CATEGORIES,
} from '#/lib/record-workflows'
import type {
  RecordWorkflow,
  StatusCategory,
  WorkflowStatus,
} from '#/lib/record-workflows'
import { statusWord } from '#/lib/status-words'

/** One column of the board: a status of the workflow, or one it no longer names. */
export interface BoardColumn {
  status: WorkflowStatus
  /** False for a status records still hold that the workflow no longer names. */
  inWorkflow: boolean
}

export interface BoardGroup {
  category: StatusCategory
  columns: BoardColumn[]
}

/**
 * The columns of a kind's board in category order. A record can hold a status
 * the workflow does not name (one the lab removed, an older record): it keeps
 * a column of its own, read as its category says, so no card disappears.
 */
export function boardGroups(
  flow: Pick<RecordWorkflow, 'statuses'>,
  kind: string,
  statusesInUse: Iterable<string>,
): BoardGroup[] {
  const named = new Set(flow.statuses.map((s) => s.key))
  const extra = new Map<string, WorkflowStatus>()

  for (const key of statusesInUse) {
    if (named.has(key) || extra.has(key)) continue

    extra.set(key, {
      key,
      label: statusWord(key, kind),
      category: statusCategory(kind, key, flow) ?? 'active',
      position: 1000,
      isInitial: false,
      setBy: null,
    })
  }

  const extras = [...extra.values()]

  return STATUS_CATEGORIES.flatMap((category) => {
    const columns: BoardColumn[] = [
      ...(groupStatuses(flow).find((g) => g.category === category)?.statuses ??
        []),
    ].map((status) => ({ status, inWorkflow: true }))

    for (const status of extras)
      if (status.category === category)
        columns.push({ status, inWorkflow: false })

    return columns.length > 0 ? [{ category, columns }] : []
  })
}

/** Why a drop is refused before it reaches the database. */
export type MoveBlock =
  /** A review sets this status (or approves into it): send the record for review. */
  | { reason: 'review'; sendsForReview: boolean }
  /** Only a reviewer's return puts a record here. */
  | { reason: 'return' }
  /** Signing sets this status. */
  | { reason: 'signature' }
  /** A built-in workflow has never allowed this move by hand. */
  | { reason: 'not_allowed' }
  /** The status is one the workflow no longer names. */
  | { reason: 'unknown_status' }

/** A built-in experiment in draft is started, not moved: `api.start_experiment`. */
export function isExperimentStart(
  flow: Pick<RecordWorkflow, 'source'>,
  kind: string,
  from: string,
  to: string,
): boolean {
  return (
    flow.source === 'built_in' &&
    kind === 'experiment' &&
    from === 'draft' &&
    to === 'in_progress'
  )
}

/**
 * What stops a record moving from `from` to the column, or null when the move
 * may go ahead. Reads the same rules `api.move_record` keeps.
 */
export function moveBlock(
  flow: Pick<RecordWorkflow, 'source' | 'needsReview' | 'statuses'>,
  kind: string,
  from: string,
  column: BoardColumn,
): MoveBlock | null {
  const target = column.status

  if (!column.inWorkflow) return { reason: 'unknown_status' }

  const fromCategory = statusCategory(kind, from, flow)

  if (target.setBy === 'review')
    return {
      reason: 'review',
      sendsForReview: fromCategory !== 'in_review',
    }

  if (target.setBy === 'approval')
    return { reason: 'review', sendsForReview: fromCategory !== 'in_review' }

  if (target.setBy === 'return') return { reason: 'return' }

  if (target.setBy === 'signature') return { reason: 'signature' }

  if (flow.needsReview && target.category === 'done')
    return { reason: 'review', sendsForReview: fromCategory !== 'in_review' }

  if (
    !isExperimentStart(flow, kind, from, target.key) &&
    !builtInMoveAllowed(flow, kind, from, target.key)
  )
    return { reason: 'not_allowed' }

  return null
}

/** Whether the move asks why: back to an earlier category, or an experiment's own moves. */
export function moveNeedsReason(
  flow: Pick<RecordWorkflow, 'source' | 'reasonWhenBackwards' | 'statuses'>,
  kind: string,
  from: string,
  target: Pick<WorkflowStatus, 'key' | 'category'>,
): boolean {
  const current = statusCategory(kind, from, flow)

  if (current === null) return false

  if (isExperimentStart(flow, kind, from, target.key)) return false

  // An experiment's own moves have always asked why once it has started.
  if (
    flow.source === 'built_in' &&
    kind === 'experiment' &&
    current !== 'not_started'
  )
    return true

  return flow.reasonWhenBackwards && movesBackwards(current, target.category)
}

async function metadataVersionOf(
  client: Pick<DataClient, 'list'>,
  recordId: string,
): Promise<number> {
  const rows = await client.list<{ metadata_version: number }>(
    'records',
    `?id=eq.${encodeURIComponent(recordId)}&select=metadata_version&limit=1`,
  )

  const version = rows.at(0)?.metadata_version

  if (version === undefined) throw new Error('This record is not available.')

  return Number(version)
}

/**
 * Moves a record to a status of its workflow on its newest version. A built-in
 * experiment leaving draft is started, as its page does; every other move is
 * `move_record`, and the database says no when a rule is broken.
 */
export async function moveRecordNow(
  client: Pick<DataClient, 'list' | 'rpc'>,
  input: {
    recordId: string
    status: string
    reason?: string | null
    /** Start the experiment instead of moving it. */
    start?: boolean
  },
): Promise<void> {
  const expectedMetadataVersion = await metadataVersionOf(
    client,
    input.recordId,
  )

  if (input.start) {
    await client.rpc('start_experiment', {
      p_record_id: input.recordId,
      p_expected_metadata_version: expectedMetadataVersion,
      p_protocol_version_id: null,
      p_reason: input.reason?.trim() || 'Started from the board',
    })

    return
  }

  await moveRecord(client, {
    recordId: input.recordId,
    status: input.status,
    expectedMetadataVersion,
    reason: input.reason,
  })
}
