import type { DataClient } from '#/lib/data-client'
import { DataClientError, createDataClient } from '#/lib/data-client'
import { EMPTY_RICH_TEXT_PAYLOAD } from '#/lib/blocks'
import type { RichTextPayload } from '#/lib/blocks'
import { replyToComment } from '#/lib/comments-data'
import { fetchBlocksForRecord } from '#/lib/notebook-data'
import type { NotebookBlock } from '#/lib/notebook-data'
import { updateBlockPayload } from '#/lib/notebook-mutations'
import { fetchComposedSheetRows } from '#/lib/sheet-composition-data'
import type {
  ComposedSheetCellValue,
  ComposedSheetSnapshot,
} from '#/lib/sheet-composition-data'
import { fetchSheetInstance } from '#/lib/sheet-instance-data'
import { mutateSheetLocalState } from '#/lib/sheet-local-data'
import {
  resolveSheetWriteTarget,
  writeSheetCells,
} from '#/lib/sheet-write-back'
import type { SheetWriteTarget } from '#/lib/sheet-write-back'
import type { OfflineEdit, OfflineEditScope, OfflineEditStore } from './store'

export type OfflineReplayStatus = 'committed' | 'conflict' | 'held' | 'failed'

export type OfflineReplayReason =
  | 'overlap'
  | 'conflict_raise_failed'
  | 'sheet_conflict_unresolved'
  | 'refused'
  | 'commit_failed'

export interface OfflineReplayOutcome {
  editId: string
  sequence: number
  kind: OfflineEdit['kind']
  status: OfflineReplayStatus

  reason: OfflineReplayReason | null

  message: string

  conflictId: string | null

  sheetInstanceId: string | null
}

export interface HeldCalculation {
  sheetInstanceId: string
  rowId: string | null
  columnId: string | null
  conflictId: string | null

  message: string
}

export interface OfflineReplayReport {
  outcomes: OfflineReplayOutcome[]
  committedEditIds: string[]
  conflicts: OfflineReplayOutcome[]
  held: OfflineReplayOutcome[]
  failed: OfflineReplayOutcome[]
  heldCalculations: HeldCalculation[]
}

export class OfflineReplayOverlapError extends Error {
  constructor(
    message = 'The server moved past the revision this edit was based on.',
  ) {
    super(message)
    this.name = 'OfflineReplayOverlapError'
  }
}

export class OfflineReplayRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OfflineReplayRefusedError'
  }
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters
export function isOfflineReplayOverlap(error: unknown): boolean {
  if (error instanceof OfflineReplayOverlapError) return true

  if (error instanceof DataClientError) {
    if (error.code === 'stale_version' || error.code === 'conflict') return true
  }

  const code =
    error &&
    // oxlint-disable-next-line anti-slop/no-runtime-typeof
    typeof error === 'object' &&
    'code' in error &&
    // oxlint-disable-next-line anti-slop/no-runtime-typeof
    typeof error.code === 'string'
      ? error.code
      : ''

  if (code === 'SB001' || code === 'SB073') return true

  // oxlint-disable-next-line typescript/no-base-to-string
  const message = error instanceof Error ? error.message : String(error ?? '')

  return /SB001|SB073|stale|revision conflict/i.test(message)
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters
function isRefused(error: unknown): boolean {
  if (error instanceof OfflineReplayRefusedError) return true

  if (error instanceof DataClientError)
    return error.status >= 400 && error.status < 500

  if (error instanceof Error) {
    if (error.name === 'ZodError') return true

    if (
      error.name === 'SheetBatchValidationError' ||
      error.name === 'SheetMixedAuthorityWriteError'
    )
      return true

    if (
      /unresolved_target|ambiguous_target|calculated_read_only/.test(
        error.message,
      )
    )
      return true
  }

  return false
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters
function failureReason(error: unknown): OfflineReplayReason {
  return isRefused(error) ? 'refused' : 'commit_failed'
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters
function failureMessage(error: unknown, reason: OfflineReplayReason): string {
  // oxlint-disable-next-line typescript/no-base-to-string
  const detail = error instanceof Error ? error.message : String(error ?? '')

  return reason === 'refused'
    ? `The server refused this edit; it stays queued. ${detail}`.trim()
    : `This edit could not be sent; it stays queued. ${detail}`.trim()
}

export type OfflineCellEdit = Extract<OfflineEdit, { kind: 'cell' }>

export interface OfflineReplayPort {
  commit: (edit: OfflineEdit) => Promise<void>

  raiseCellConflict: (edit: OfflineCellEdit) => Promise<string | null>

  keepMyBlockEdit?: (edit: OfflineBlockPayloadEdit) => Promise<void>

  readServerBlockPayload?: (
    edit: OfflineBlockPayloadEdit,
  ) => Promise<NotebookBlock['payload'] | null>
}

export type OfflineBlockPayloadEdit = Extract<
  OfflineEdit,
  { kind: 'block_payload' }
>

// oxlint-disable-next-line anti-slop/no-unknown-parameters
export function samePayload(a: unknown, b: unknown): boolean {
  if (a === b) return true

  // oxlint-disable-next-line anti-slop/no-runtime-typeof
  if (typeof a !== typeof b || a === null || b === null) return false

  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => samePayload(item, b[index]))
    )
  }

  // oxlint-disable-next-line anti-slop/no-runtime-typeof
  if (typeof a !== 'object') return false
  // SAFETY: Both operands are non-null objects of the same native type. Indexed

  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type
  const left = a as Record<string, unknown>
  // SAFETY: The preceding native type/null checks establish an object, not its values.
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)

  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => key in right && samePayload(left[key], right[key]))
  )
}

function sheetIdOf(edit: OfflineEdit): string | null {
  return edit.kind === 'block_text' || edit.kind === 'block_payload'
    ? null
    : edit.sheetInstanceId
}

function mutatesSheet(edit: OfflineEdit): boolean {
  return edit.kind === 'cell' || edit.kind === 'row'
}

function holdMessage(
  sheetInstanceId: string,
  blocked: HeldCalculation,
): string {
  const cell =
    blocked.rowId && blocked.columnId
      ? ` on row ${blocked.rowId} · ${blocked.columnId}`
      : ''

  return (
    `Held: ${sheetInstanceId} has an unresolved conflict${cell}, ` +
    'and this edit depends on it.'
  )
}

function conflictMessage(edit: OfflineEdit): string {
  return edit.kind === 'cell'
    ? 'This cell changed on the server since this device edited it; both values are kept as a conflict.'
    : edit.kind === 'block_payload'
      ? 'This block was changed by someone else while you were offline. Your version is kept here so you can choose which to keep.'
      : 'The server moved past the revision this edit was based on; it is kept for review.'
}

export async function replayOfflineEdits(input: {
  scope: OfflineEditScope
  store: OfflineEditStore
  port: OfflineReplayPort
}): Promise<OfflineReplayReport> {
  const edits = await input.store.listEdits(input.scope)
  const outcomes: OfflineReplayOutcome[] = []
  const committedEditIds: string[] = []
  const conflicts: OfflineReplayOutcome[] = []
  const held: OfflineReplayOutcome[] = []
  const failed: OfflineReplayOutcome[] = []
  const heldCalculations: HeldCalculation[] = []
  const blocked = new Map<string, HeldCalculation>()

  for (const edit of edits) {
    const sheetInstanceId = sheetIdOf(edit)

    const base = {
      editId: edit.id,
      sequence: edit.sequence,
      kind: edit.kind,
      sheetInstanceId,
    }

    const blocker =
      sheetInstanceId && mutatesSheet(edit)
        ? blocked.get(sheetInstanceId)
        : undefined

    if (blocker) {
      const outcome: OfflineReplayOutcome = {
        ...base,
        status: 'held',
        reason: 'sheet_conflict_unresolved',
        message: holdMessage(sheetInstanceId!, blocker),
        conflictId: blocker.conflictId,
      }

      held.push(outcome)
      outcomes.push(outcome)
      continue
    }

    try {
      await input.port.commit(edit)
    } catch (error) {
      if (isOfflineReplayOverlap(error)) {
        if (edit.kind === 'cell') {
          try {
            const conflictId = await input.port.raiseCellConflict(edit)

            const blockedCell: HeldCalculation = {
              sheetInstanceId: edit.sheetInstanceId,
              rowId: edit.rowId,
              columnId: edit.columnId,
              conflictId,
              message:
                `Calculations that depend on row ${edit.rowId} · ${edit.columnId} ` +
                'are held until this conflict is resolved.',
            }

            blocked.set(edit.sheetInstanceId, blockedCell)
            heldCalculations.push(blockedCell)

            const outcome: OfflineReplayOutcome = {
              ...base,
              status: 'conflict',
              reason: 'overlap',
              message: conflictMessage(edit),
              conflictId,
            }

            conflicts.push(outcome)
            outcomes.push(outcome)
          } catch (raiseError) {
            const outcome: OfflineReplayOutcome = {
              ...base,
              status: 'failed',
              reason: 'conflict_raise_failed',
              message:
                'This edit overlaps a server change, but the conflict could not be recorded; it stays queued. ' +
                (raiseError instanceof Error ? raiseError.message : ''),
              conflictId: null,
            }

            failed.push(outcome)
            outcomes.push(outcome)
          }
        } else {
          if (sheetInstanceId) {
            const blockedCell: HeldCalculation = {
              sheetInstanceId,
              rowId: null,
              columnId: null,
              conflictId: null,
              message: `A queued edit to ${sheetInstanceId} is stale and is held until it is reviewed.`,
            }

            blocked.set(sheetInstanceId, blockedCell)
            heldCalculations.push(blockedCell)
          }

          const outcome: OfflineReplayOutcome = {
            ...base,
            status: 'conflict',
            reason: 'overlap',
            message: conflictMessage(edit),
            conflictId: null,
          }

          conflicts.push(outcome)
          outcomes.push(outcome)
        }
      } else {
        const reason = failureReason(error)

        const outcome: OfflineReplayOutcome = {
          ...base,
          status: 'failed',
          reason,
          message: failureMessage(error, reason),
          conflictId: null,
        }

        failed.push(outcome)
        outcomes.push(outcome)
      }

      continue
    }

    await input.store.removeEdits(input.scope, [edit.id])
    committedEditIds.push(edit.id)
    outcomes.push({
      ...base,
      status: 'committed',
      reason: null,
      message: 'Committed.',
      conflictId: null,
    })
  }

  return {
    outcomes,
    committedEditIds,
    conflicts,
    held,
    failed,
    heldCalculations,
  }
}

export function shouldReplayOfflineEdits(
  previousStatus: string,
  nextStatus: string,
): boolean {
  return nextStatus === 'live' && previousStatus !== 'live'
}

export function richTextPayloadFromText(text: string): RichTextPayload {
  const lines = text.split(/\r?\n/)

  if (text.length === 0) return EMPTY_RICH_TEXT_PAYLOAD

  return {
    doc: {
      type: 'doc',
      content: lines.map((line) =>
        line.length === 0
          ? { type: 'paragraph' as const }
          : {
              type: 'paragraph' as const,
              content: [{ type: 'text' as const, text: line }],
            },
      ),
    },
  }
}

export function retryTokenForEdit(editId: string): string {
  const hash = (seed: number): string => {
    let value = seed >>> 0

    for (let index = 0; index < editId.length; index += 1) {
      value ^= editId.charCodeAt(index)
      value = Math.imul(value, 0x01000193) >>> 0
    }

    for (let index = editId.length - 1; index >= 0; index -= 1) {
      value ^= editId.charCodeAt(index)
      value = Math.imul(value, 0x85ebca6b) >>> 0
    }

    return value.toString(16).padStart(8, '0')
  }

  const hex = (
    hash(0x811c9dc5) +
    hash(0x9e3779b9) +
    hash(0x85ebca6b) +
    hash(0xc2b2ae35)
  ).slice(0, 32)

  const versioned = `${hex.slice(0, 12)}4${hex.slice(13, 16)}`
  const variant = `${((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16)}${hex.slice(17)}`

  return `${versioned.slice(0, 8)}-${versioned.slice(8, 12)}-${versioned.slice(12, 16)}-${variant.slice(0, 4)}-${variant.slice(4, 16)}`
}

async function readServerCellValue(
  instanceId: string,
  rowId: string,
  columnId: string,
  composition: ComposedSheetSnapshot | null,
  client: DataClient,
): Promise<ComposedSheetCellValue | null> {
  try {
    const projected = composition?.boundProjection?.rows.find(
      (row) => row.rowKey === rowId,
    )

    const bound = projected?.values[columnId]

    if (bound) return bound.kind === 'present' ? bound.value : null

    if (composition?.localFieldIds.includes(columnId)) {
      const instance = await fetchSheetInstance(instanceId, client)
      const row = instance?.state.localValues[rowId]

      return row && columnId in row ? row[columnId] : null
    }
  } catch {
    // A remote value we cannot read is recorded as absent rather than
    // invented; the conflict still carries the local side and the row/column.
  }

  return null
}

export interface CanonicalOfflineReplayWriterOptions {
  client?: DataClient

  recordId?: string

  userId: string
}

export function createCanonicalOfflineReplayWriter(
  options: CanonicalOfflineReplayWriterOptions,
): OfflineReplayPort {
  const client = options.client ?? createDataClient()
  const sheetRevisions = new Map<string, number>()
  const compositions = new Map<string, ComposedSheetSnapshot>()

  async function compositionFor(
    instanceId: string,
    fresh = false,
  ): Promise<ComposedSheetSnapshot> {
    if (fresh) compositions.delete(instanceId)
    const cached = compositions.get(instanceId)

    if (cached) return cached
    const next = await fetchComposedSheetRows(instanceId, {}, client)
    compositions.set(instanceId, next)

    return next
  }

  async function serverBlock(edit: OfflineBlockPayloadEdit) {
    if (!options.recordId) return null
    const blocks = await fetchBlocksForRecord(client, options.recordId)

    return blocks.find((block) => block.id === edit.blockId) ?? null
  }

  return {
    async keepMyBlockEdit(edit) {
      const current = await serverBlock(edit)

      if (!current) {
        throw new OfflineReplayRefusedError(
          'the block this edit was made to no longer exists',
        )
      }

      await updateBlockPayload(client, {
        blockId: edit.blockId,
        payload: edit.payload,
        expectedVersion: current.version,
        payloadSchemaVersion: edit.payloadSchemaVersion,
      })
    },

    async readServerBlockPayload(edit) {
      try {
        const current = await serverBlock(edit)

        return current?.payload ?? null
      } catch {
        return null
      }
    },

    async commit(edit) {
      switch (edit.kind) {
        case 'block_payload':
          try {
            await updateBlockPayload(client, {
              blockId: edit.blockId,
              payload: edit.payload,
              expectedVersion: edit.expectedRevision,
              payloadSchemaVersion: edit.payloadSchemaVersion,
            })
          } catch (error) {
            if (!isOfflineReplayOverlap(error)) throw error

            const current = await serverBlock(edit).catch(() => null)

            if (current && samePayload(current.payload, edit.payload)) return
            throw error
          }

          return

        case 'block_text':
          await updateBlockPayload(client, {
            blockId: edit.blockId,
            payload: richTextPayloadFromText(edit.text),
            expectedVersion: edit.expectedRevision,
          })

          return

        case 'cell': {
          const composition = await compositionFor(edit.sheetInstanceId)

          const expected =
            sheetRevisions.get(edit.sheetInstanceId) ?? edit.expectedRevision

          if (composition.revision !== expected) {
            throw new OfflineReplayOverlapError(
              `Sheet revision ${composition.revision} is past the ${expected} this edit was based on.`,
            )
          }

          let target: SheetWriteTarget

          try {
            target = resolveSheetWriteTarget({
              composition,
              rowKey: edit.rowId,
              columnId: edit.columnId,
            })
          } catch (error) {
            throw new OfflineReplayRefusedError(
              error instanceof Error ? error.message : 'unresolved cell target',
            )
          }

          await writeSheetCells(
            {
              composition,
              cells: [
                {
                  rowKey: edit.rowId,
                  columnId: edit.columnId,
                  value: edit.value,
                },
              ],
              retryToken: retryTokenForEdit(edit.id),
            },
            client,
          )

          sheetRevisions.set(
            edit.sheetInstanceId,
            expected + (target.kind === 'local' ? 1 : 0),
          )
          compositions.delete(edit.sheetInstanceId)

          return
        }

        case 'row': {
          const expected =
            sheetRevisions.get(edit.sheetInstanceId) ?? edit.expectedRevision

          const rowKey = edit.rowKey ?? globalThis.crypto.randomUUID()

          const next = await mutateSheetLocalState(
            {
              instanceId: edit.sheetInstanceId,
              expectedRevision: expected,
              retryToken: retryTokenForEdit(edit.id),
              rows: [{ kind: 'local', rowKey }],
              cells: Object.entries(edit.values).map(([columnId, value]) => ({
                rowKey,
                fieldId: columnId,
                value,
              })),
            },
            client,
          )

          sheetRevisions.set(edit.sheetInstanceId, next.revision)
          compositions.delete(edit.sheetInstanceId)

          return
        }

        case 'comment': {
          if (!edit.parentId) {
            throw new OfflineReplayRefusedError(
              'a draft comment has no cell or row anchor, so it cannot be created',
            )
          }

          await replyToComment(client, edit.parentId, edit.body, edit.mentions)

          return
        }
      }
    },

    async raiseCellConflict(edit) {
      let composition: ComposedSheetSnapshot | null = null

      try {
        composition = await compositionFor(edit.sheetInstanceId, true)
      } catch {
        // The conflict is still worth raising without a remote value: the
        // local side, row and column are enough for a person to decide.
      }

      const remoteValue = await readServerCellValue(
        edit.sheetInstanceId,
        edit.rowId,
        edit.columnId,
        composition,
        client,
      )

      const conflict = await client.rpc<{ id?: string } | null>(
        'record_cell_conflict',
        {
          p_instance_id: edit.sheetInstanceId,
          p_row_key: edit.rowId,
          p_field_id: edit.columnId,
          p_local_value: edit.value,
          p_local_author_user_id: options.userId,
          p_local_at: edit.createdAt,
          p_remote_value: remoteValue,
          p_remote_author_user_id: null,
          p_remote_at: null,
        },
      )

      return conflict?.id ?? null
    },
  }
}
