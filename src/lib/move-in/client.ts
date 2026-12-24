import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import type { JsonObject, JsonValue } from '#/lib/workspace-admin'

import { FILE_KINDS, MOVE_KINDS } from './kinds'
import type { KnownItems, KnownTarget, PlannedItem } from './check'

/** Items sent to the database in one call (its limit is 5,000). */
export const ADD_ITEMS_CHUNK = 2_000

const kindCountSchema = z.object({
  total: z.number().catch(0),
  done: z.number().catch(0),
  failed: z.number().catch(0),
  pending: z.number().catch(0),
  undone: z.number().catch(0),
  kept: z.number().catch(0),
})

const failedItemSchema = z.object({
  kind: z.string(),
  key: z.string().nullable().catch(null),
  row: z.number().nullable().catch(null),
  name: z.string().nullable().catch(null),
  oldId: z.string().nullable().catch(null),
  fileId: z.string().nullable().catch(null),
  error: z.string().nullable().catch(null),
})

export const MOVE_STATUSES = [
  'draft',
  'running',
  'stopped',
  'done',
  'undoing',
  'undone',
] as const

export type MoveStatus = (typeof MOVE_STATUSES)[number]

const rawMoveSchema = z.object({
  id: z.string(),
  source: z.string().catch(''),
  status: z.enum(MOVE_STATUSES).catch('draft'),
  item_count: z.number().catch(0),
  done_count: z.number().catch(0),
  failed_count: z.number().catch(0),
  undone_count: z.number().catch(0),
  kept_count: z.number().catch(0),
  left_out_count: z.number().catch(0),
  already_in_count: z.number().catch(0),
  created_by_user_id: z.string().nullable().catch(null),
  created_at: z.string().nullable().catch(null),
  started_at: z.string().nullable().catch(null),
  finished_at: z.string().nullable().catch(null),
  undone_at: z.string().nullable().catch(null),
  counts: z.record(z.string(), kindCountSchema).catch({}),
  failed: z.array(failedItemSchema).catch([]),
  kept: z
    .array(
      z.object({ kind: z.string(), name: z.string().nullable().catch(null) }),
    )
    .catch([]),
})

export interface LabMove {
  id: string
  source: string
  status: MoveStatus
  createdAt: string | null
  startedAt: string | null
  finishedAt: string | null
  counts: Array<{ kind: string } & z.infer<typeof kindCountSchema>>
  failed: MoveFailure[]
  kept: number
  items: number
  done: number
  failedCount: number
  undone: number
  /** Rows left out on purpose in the check: not failures. */
  leftOut: number
  /** Rows matched to something already in Sheetbase and skipped. */
  alreadyIn: number
}

export type MoveFailure = z.infer<typeof failedItemSchema>

export function readLabMove(raw: JsonValue): LabMove {
  const m = rawMoveSchema.parse(raw)

  return {
    id: m.id,
    source: m.source,
    status: m.status,
    createdAt: m.created_at,
    startedAt: m.started_at,
    finishedAt: m.finished_at ?? m.undone_at,
    counts: [...MOVE_KINDS, ...FILE_KINDS].flatMap((kind) => {
      return Object.hasOwn(m.counts, kind) ? [{ kind, ...m.counts[kind] }] : []
    }),
    failed: m.failed,
    kept: m.kept_count,
    items: m.item_count,
    done: m.done_count,
    failedCount: m.failed_count,
    undone: m.undone_count,
    leftOut: m.left_out_count,
    alreadyIn: m.already_in_count,
  }
}

/** The items as plain JSON, the way the database takes them. */
function toJson(items: readonly object[]): JsonValue {
  return z.json().parse(JSON.parse(JSON.stringify(items)))
}

const addedSchema = z.object({ added: z.number(), total: z.number() })

/** A notebook or data file as the database takes it, once it is uploaded. */
export interface MoveFileItem {
  kind: 'notebooks' | 'datafiles'
  key: string
  name: string
  sha256: string
  fileRecordId?: string
  importFileId?: string
  project?: { kind: 'existing'; id: string }
}

export const moveQueryKeys = {
  move: (id: string) => ['lab-move', id] as const,
  list: ['lab-moves'] as const,
  example: (id: string) => ['lab-move', id, 'example'] as const,
}

export async function createLabMove(
  client: DataClient,
  input: {
    source: string
    projectId: string | null
    storageRoomId: string | null
    leftOut: number
    alreadyIn: number
  },
): Promise<string> {
  const row = await client.rpc<{ id: string }>('create_lab_move', {
    p_source: input.source,
    p_project_id: input.projectId,
    p_storage_room_id: input.storageRoomId,
    p_left_out: input.leftOut,
    p_already_in: input.alreadyIn,
  })

  return row.id
}

/** Send the checked items in order, in calls the database accepts. */
export async function addLabMoveItems(
  client: DataClient,
  moveId: string,
  items: readonly (PlannedItem | MoveFileItem)[],
  onProgress?: (sent: number) => void,
): Promise<number> {
  const starts = Array.from(
    { length: Math.ceil(items.length / ADD_ITEMS_CHUNK) },
    (_, n) => n * ADD_ITEMS_CHUNK,
  )

  // The order of the items matters, so each chunk waits for the one before.
  return starts.reduce(
    (previous, at) =>
      previous.then(async () => {
        const result = addedSchema.parse(
          await client.rpc('add_lab_move_items', {
            p_move_id: moveId,
            p_items: toJson(items.slice(at, at + ADD_ITEMS_CHUNK)),
          }),
        )

        onProgress?.(Math.min(items.length, at + ADD_ITEMS_CHUNK))

        return result.total
      }),
    Promise.resolve(0),
  )
}

const KNOWN_TARGET = z.union([
  z.object({ kind: z.literal('existing'), id: z.string(), label: z.string() }),
  z.object({ kind: z.literal('former-member'), label: z.string() }),
])

/** What earlier moves and the lab already hold, for the check. */
export async function labMoveAlreadyIn(
  client: DataClient,
  source: string,
  kinds: readonly string[],
): Promise<KnownItems> {
  const raw = await client.rpc<JsonValue>('lab_move_already_in', {
    p_source: source,
    p_kinds: [...kinds],
  })

  const rows = z
    .array(z.object({ key: z.string(), target: KNOWN_TARGET }))
    .catch([])
    .parse(raw)

  const known = new Map<string, KnownTarget[]>()

  for (const row of rows)
    known.set(row.key, [...(known.get(row.key) ?? []), row.target])

  return known
}

const act = (name: string) => (client: DataClient, moveId: string) =>
  client.rpc<JsonObject>(name, { p_move_id: moveId })

export const startLabMove = act('start_lab_move')
export const stopLabMove = act('stop_lab_move')

/** Starting again resumes a stopped move and retries failed items. */
export const resumeLabMove = act('start_lab_move')

export const undoLabMove = act('undo_lab_move')

export async function getLabMove(
  client: DataClient,
  moveId: string,
): Promise<LabMove> {
  return readLabMove(
    await client.rpc<JsonValue>('get_lab_move', { p_move_id: moveId }),
  )
}

/** Moves that are not finished, newest first, for "a move is in progress". */
export async function openLabMoves(
  client: DataClient,
): Promise<Array<{ id: string; source: string; status: MoveStatus }>> {
  const rows = await client.list<{
    id: string
    source: string
    status: string
  }>(
    'lab_moves',
    '?select=id,source,status&status=in.(running,stopped)&order=created_at.desc&limit=5',
  )

  return rows.flatMap((r) => {
    const status = z.enum(MOVE_STATUSES).safeParse(r.status)

    return status.success
      ? [{ id: r.id, source: r.source, status: status.data }]
      : []
  })
}

/** One item a move brought in, as it shows on its record. */
export interface MovedExample {
  recordId: string
  recordKind: string
  identifier: string
  oldId: string | null
  firstMadeOn: string | null
  firstMadeBy: string | null
}

const exampleRow = z.object({
  old_id: z.string().nullable().catch(null),
  first_made_on: z.string().nullable().catch(null),
  first_made_by_name: z.string().nullable().catch(null),
  record: z.object({
    id: z.string(),
    kind: z.string(),
    identifier: z.string(),
  }),
})

/** The first item the move brought in, so the done page can show a real one. */
export async function movedExample(
  client: DataClient,
  moveId: string,
): Promise<MovedExample | null> {
  const rows = await client.list<unknown>(
    'moved_in_origins',
    `?select=old_id,first_made_on,first_made_by_name,record:records(id,kind,identifier)&move_id=eq.${moveId}&record_id=not.is.null&order=created_at.asc&limit=1`,
  )

  const row = exampleRow.safeParse(rows.at(0))

  if (!row.success) return null

  return {
    recordId: row.data.record.id,
    recordKind: row.data.record.kind,
    identifier: row.data.record.identifier,
    oldId: row.data.old_id,
    firstMadeOn: row.data.first_made_on,
    firstMadeBy: row.data.first_made_by_name,
  }
}

export function moveProgress(move: LabMove): { done: number; total: number } {
  return move.counts.reduce(
    (sum, c) => ({
      done: sum.done + c.done + c.failed,
      total: sum.total + c.total,
    }),
    { done: 0, total: 0 },
  )
}

export const isMoveBusy = (move: LabMove) =>
  move.status === 'running' || move.status === 'undoing'
