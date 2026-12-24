import { useSyncExternalStore } from 'react'

import { checkMove, choiceKey, fixKey } from './check'
import type {
  KnownItems,
  MoveCheck,
  MoveFile,
  ProblemCode,
  ProblemFix,
  ValueChoice,
} from './check'
import { checkAttachments } from './attachments'
import type { MoveAttachment } from './attachments'
import { distinctValues } from './values'
import { MATCHED_TARGETS } from './kinds'
import type { MoveTarget } from './kinds'

export const MOVE_STEPS = [
  'files',
  'columns',
  'values',
  'check',
  'move',
] as const

export type MoveStep = (typeof MOVE_STEPS)[number]

/**
 * What the person has set up so far, before anything is saved. It lives in
 * memory for the visit, so going to another page in the app and coming back
 * keeps it; once the move starts, the database holds it.
 */
export interface MoveDraft {
  source: string
  files: readonly MoveFile[]
  /** Notebooks and data files, each kept whole. */
  attachments: readonly MoveAttachment[]
  choices: ReadonlyMap<string, ValueChoice>
  fixes: ReadonlyMap<string, ProblemFix>
  projectId: string | null
  storageRoomId: string | null
  check: MoveCheck | null
}

export const EMPTY_DRAFT: MoveDraft = {
  source: '',
  files: [],
  attachments: [],
  choices: new Map(),
  fixes: new Map(),
  projectId: null,
  storageRoomId: null,
  check: null,
}

let draft: MoveDraft = EMPTY_DRAFT
const listeners = new Set<() => void>()

export function updateDraft(change: (current: MoveDraft) => MoveDraft) {
  // Any change to the setup makes an earlier check out of date.
  draft = { ...change(draft), check: null }

  for (const listener of listeners) listener()
}

export function setCheck(check: MoveCheck) {
  draft = { ...draft, check }

  for (const listener of listeners) listener()
}

export function resetDraft() {
  draft = EMPTY_DRAFT

  for (const listener of listeners) listener()
}

export function useDraft(): MoveDraft {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    () => draft,
    () => EMPTY_DRAFT,
  )
}

export const draftItemCount = (
  files: readonly MoveFile[],
  attachments: readonly MoveAttachment[] = [],
) => files.reduce((sum, f) => sum + f.rows.length, 0) + attachments.length

/** One row of "match values": a value spelled a few ways, used by many rows. */
export interface ValueRow {
  target: MoveTarget
  key: string
  spellings: string[]
  rows: number
}

/** Every different value of every matched column, once, across all files. */
export function valueRows(files: readonly MoveFile[]): ValueRow[] {
  const byTarget = new Map<MoveTarget, string[]>()

  for (const file of files)
    file.columns.forEach((column, i) => {
      if (!MATCHED_TARGETS.has(column.target)) return

      // A storage place is a path made from several columns, matched by the
      // database while it builds the freezers; it is not matched here.
      if (column.target === 'storagePlace') return
      const list = byTarget.get(column.target) ?? []

      for (const row of file.rows) list.push(row.at(i) ?? '')
      byTarget.set(column.target, list)
    })

  return [...byTarget.entries()].flatMap(([target, values]) =>
    distinctValues(values).map((d) => ({ target, ...d })),
  )
}

export const valueRowKey = (row: ValueRow) => choiceKey(row.target, row.key)

export function runCheck(current: MoveDraft, alreadyIn: KnownItems): MoveCheck {
  const rows = checkMove(current.files, {
    choices: current.choices,
    fixes: current.fixes,
    alreadyIn,
  })

  const files = checkAttachments(current.attachments, {
    fixes: current.fixes,
    alreadyIn,
    projectId: current.projectId,
  })

  return {
    ...rows,
    files: files.files,
    problems: [...rows.problems, ...files.problems],
    alreadyIn: rows.alreadyIn + files.alreadyIn,
    leftOut: rows.leftOut + files.leftOut,
    needYou: rows.needYou + files.needYou,
  }
}

export function withFix(
  current: MoveDraft,
  fileId: string,
  code: ProblemCode,
  fix: ProblemFix,
): MoveDraft {
  const fixes = new Map(current.fixes)

  fixes.set(fixKey(fileId, code), fix)

  return { ...current, fixes }
}

const NEEDS_PROJECT: readonly string[] = ['registry', 'samples', 'materials']

/** Samples, materials and registry entries belong to a project. */
export function needsProject(
  files: readonly MoveFile[],
  attachments: readonly MoveAttachment[] = [],
): boolean {
  return (
    attachments.length > 0 ||
    files.some(
      (f) =>
        NEEDS_PROJECT.includes(f.kind) &&
        !f.columns.some((c) => c.target === 'project'),
    )
  )
}

/** New freezers go in a room, whenever a file names where things are kept. */
export function needsRoom(files: readonly MoveFile[]): boolean {
  return files.some((f) => f.columns.some((c) => c.target === 'storagePlace'))
}
