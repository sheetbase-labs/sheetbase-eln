import {
  LINK_TARGETS,
  MATCHED_TARGETS,
  MOVE_ITEM_LIMIT,
  moveOrder,
} from './kinds'
import type { FileKind, MoveKind, MoveTarget } from './kinds'
import {
  dateOrder,
  placePath,
  readDate,
  readQuantity,
  splitPlace,
  valueKey,
} from './values'
import type { DateOrder } from './values'

export interface MoveColumn {
  target: MoveTarget
  unit: string | null
}

export interface MoveFile {
  id: string
  name: string
  kind: MoveKind
  /** The file as dropped, kept so it can be moved in whole as a data file. */
  source?: File
  headers: readonly string[]
  rows: readonly (readonly string[])[]
  columns: readonly MoveColumn[]
  /** Set when the person chose how this file's dates are written. */
  dateOrder?: DateOrder
}

/** What one different value becomes, chosen once for every row. */
export type ValueChoice =
  | { kind: 'existing'; id: string; label: string }
  | { kind: 'new'; label: string }
  | { kind: 'former-member'; label: string }
  | { kind: 'leave-empty' }

/** Choices keyed by `${target}:${valueKey}`. */
export type ValueChoices = ReadonlyMap<string, ValueChoice>

export const choiceKey = (target: MoveTarget, value: string) =>
  `${target}:${valueKey(value)}`

export type ProblemCode =
  | 'no-name'
  | 'duplicate-old-id'
  | 'parent-missing'
  | 'parent-loop'
  | 'quantity-unreadable'
  | 'quantity-wrong-unit'
  | 'date-unreadable'
  | 'dates-ambiguous'
  | 'dates-mixed'
  | 'place-taken'
  | 'value-unmatched'
  | 'same-name'
  | 'match-unclear'
  | 'file-too-big'
  | 'file-unreadable'

/** A bulk fix the person can apply to every row with one problem. */
export type ProblemFix =
  | 'use-old-id-as-name'
  | 'keep-parent-as-note'
  | 'leave-out-rows'
  | 'leave-empty'
  | 'add-as-new'

export const PROBLEM_FIXES: Readonly<
  Record<ProblemCode, readonly ProblemFix[]>
> = {
  'no-name': ['use-old-id-as-name', 'leave-out-rows'],
  'duplicate-old-id': ['leave-out-rows'],
  'parent-missing': ['keep-parent-as-note', 'leave-out-rows'],
  'parent-loop': ['keep-parent-as-note'],
  'quantity-unreadable': ['leave-empty', 'leave-out-rows'],
  'quantity-wrong-unit': ['leave-empty', 'leave-out-rows'],
  'date-unreadable': ['leave-empty', 'leave-out-rows'],
  'dates-ambiguous': [],
  'dates-mixed': ['leave-empty'],
  'place-taken': ['leave-out-rows'],
  'value-unmatched': [],
  'same-name': ['add-as-new', 'leave-out-rows'],
  'match-unclear': ['leave-out-rows', 'add-as-new'],
  'file-too-big': ['leave-out-rows'],
  'file-unreadable': ['leave-out-rows'],
}

/** Fixes keyed by `${fileId}:${code}`, applied to every row with that problem. */
export type ProblemFixes = ReadonlyMap<string, ProblemFix>

export const fixKey = (fileId: string, code: ProblemCode) => `${fileId}:${code}`

export interface MoveProblem {
  code: ProblemCode
  fileId: string
  kind: MoveKind | FileKind
  /** 1-based row numbers in the file, header excluded. */
  rows: number[]
  /** A sample of the values behind the problem, for the message. */
  examples: string[]
}

export interface PlannedItem {
  /** Stable across re-checks: the file and old ID, or the row number. */
  key: string
  fileId: string
  row: number
  kind: MoveKind
  oldId: string | null
  name: string
  type?: ValueChoice
  quantity?: { value: number; unit: string }
  storagePlace?: string[]
  barcode?: string
  email?: string
  role?: ValueChoice
  description?: string
  notes?: string
  project?: ValueChoice | { kind: 'moved'; key: string }
  /** The parent: moved in with this move, by item key, or already here. */
  madeFrom?:
    | { kind: 'moved'; key: string }
    | { kind: 'existing'; id: string; label: string }
    | { kind: 'note'; text: string }
  firstMadeOn?: string
  firstMadeBy?: ValueChoice | { kind: 'moved'; key: string }
}

/** A notebook or data file, kept whole; its upload ids are added when the move starts. */
export interface PlannedFile {
  key: string
  /** The attachment this came from. */
  fileId: string
  kind: FileKind
  name: string
  sha256: string
  project?: { kind: 'existing'; id: string }
}

export interface MoveCheck {
  /** Ready items, in the order a move saves them. */
  items: PlannedItem[]
  /** Notebooks and data files, each one item, saved after every other kind. */
  files: PlannedFile[]
  /** Items already brought in by an earlier run of this move, skipped. */
  alreadyIn: number
  problems: MoveProblem[]
  /** Rows the person left out with a fix. */
  leftOut: number
  /** Rows that need the person before the move can run. */
  needYou: number
  links: number
  tooMany: boolean
}

/** Something already in Sheetbase that a row may be. */
export type KnownTarget = Extract<
  ValueChoice,
  { kind: 'existing' } | { kind: 'former-member' }
>

/**
 * What is already in Sheetbase, from `lab_move_already_in`: keyed
 * `<kind>:id:<old id>`, `<kind>:name:<name>`, `people:email:<email>` or
 * `people:name:<name>` (values as valueKey makes them). More than one target
 * under one key means they can't be told apart.
 */
export type KnownItems = ReadonlyMap<string, readonly KnownTarget[]>

interface Context {
  choices: ValueChoices
  fixes: ProblemFixes
  alreadyIn: KnownItems
}

/** Keys a row is looked up by, best first. */
function knownKeys(
  kind: MoveKind,
  oldId: string | null,
  name: string | undefined,
  email: string | undefined,
): string[] {
  if (oldId) return [`${kind}:id:${valueKey(oldId)}`]

  if (kind === 'storage') return []

  if (kind === 'people')
    return [
      ...(email ? [`people:email:${valueKey(email)}`] : []),
      ...(name ? [`people:name:${valueKey(name)}`] : []),
    ]

  return name ? [`${kind}:name:${valueKey(name)}`] : []
}

const targetId = (t: KnownTarget) =>
  t.kind === 'existing' ? `id:${t.id}` : `name:${valueKey(t.label)}`

/** The one thing a row already is, every thing it could be, or nothing. */
function lookUp(known: KnownItems, keys: readonly string[]): KnownTarget[] {
  for (const key of keys) {
    const targets = known.get(key)

    if (targets?.length)
      return [...new Map(targets.map((t) => [targetId(t), t])).values()]
  }

  return []
}

const cell = (file: MoveFile, row: readonly string[], target: MoveTarget) =>
  file.columns
    .map((c, i) => (c.target === target ? (row.at(i) ?? '').trim() : ''))
    .filter(Boolean)

const oldIdKey = (kind: MoveKind, oldId: string) => `${kind}:${valueKey(oldId)}`

/**
 * Check every row of every file before anything is saved. Returns the items
 * in the order they are saved (by kind, then parents before children) and the
 * problems grouped per file, each with the rows it covers.
 */
export function checkMove(
  files: readonly MoveFile[],
  context: Context,
): MoveCheck {
  const problems = new Map<string, MoveProblem>()
  const leftOutRows = new Set<string>()
  let alreadyIn = 0
  let links = 0

  const report = (
    file: MoveFile,
    code: ProblemCode,
    row: number,
    example?: string,
  ) => {
    const fix = context.fixes.get(fixKey(file.id, code))

    if (fix === 'leave-out-rows') leftOutRows.add(`${file.id}:${row}`)

    const id = `${file.id}:${code}`

    const problem = problems.get(id) ?? {
      code,
      fileId: file.id,
      kind: file.kind,
      rows: [],
      examples: [],
    }

    if (row > 0) problem.rows.push(row)

    if (
      example &&
      problem.examples.length < 3 &&
      !problem.examples.includes(example)
    )
      problem.examples.push(example)
    problems.set(id, problem)

    return fix
  }

  const sorted = [...files].sort(
    (a, b) => moveOrder(a.kind) - moveOrder(b.kind),
  )

  // Old IDs of everything in this move, so links across files resolve.
  const movedIds = new Map<string, string>()
  const namesByKind = new Map<string, string>()
  // What each row may already be, and rows of one file without an old ID
  // that share a name (or a person's email), so can't be told apart.
  const matches = new Map<string, KnownTarget[]>()
  const sameName = new Set<string>()

  for (const file of sorted) {
    const seen = new Map<string, number>()
    const identities = new Map<string, string[]>()
    file.rows.forEach((row, i) => {
      const oldId = cell(file, row, 'oldId').at(0)

      const key = oldId
        ? `${file.id}:${valueKey(oldId)}`
        : `${file.id}:#${i + 1}`

      const keys = knownKeys(
        file.kind,
        oldId ?? null,
        cell(file, row, 'name').at(0),
        cell(file, row, 'email').at(0),
      )

      matches.set(key, lookUp(context.alreadyIn, keys))

      const identity = oldId ? undefined : keys.at(0)

      if (identity)
        identities.set(identity, [...(identities.get(identity) ?? []), key])

      if (oldId) {
        const k = oldIdKey(file.kind, oldId)

        if (seen.has(k)) {
          report(file, 'duplicate-old-id', i + 1, oldId)

          return
        }

        seen.set(k, i + 1)
        movedIds.set(k, key)
      }

      for (const name of [
        ...cell(file, row, 'name'),
        ...cell(file, row, 'email'),
      ]) {
        const k = oldIdKey(file.kind, name)

        if (!namesByKind.has(k)) namesByKind.set(k, key)
      }
    })

    for (const keys of identities.values())
      if (keys.length > 1) for (const key of keys) sameName.add(key)
  }

  /** The one thing a row already is, unless it must be asked about. */
  const knownAs = (key: string): KnownTarget | undefined => {
    const found = matches.get(key) ?? []

    return found.length === 1 && !sameName.has(key) ? found[0] : undefined
  }

  const resolveMoved = (kind: MoveKind, text: string) =>
    movedIds.get(oldIdKey(kind, text)) ?? namesByKind.get(oldIdKey(kind, text))

  /** A link to another row: to what it already is, or to the row itself. */
  const resolveLink = (kind: MoveKind, text: string) => {
    const key = resolveMoved(kind, text)

    if (!key) return undefined

    return knownAs(key) ?? { kind: 'moved' as const, key }
  }

  const items: PlannedItem[] = []

  for (const file of sorted) {
    const order =
      file.dateOrder ??
      dateOrder(file.rows.flatMap((r) => cell(file, r, 'firstMadeOn')))

    const dateColumnUsed = file.columns.some((c) => c.target === 'firstMadeOn')

    if (dateColumnUsed && order === 'ambiguous')
      report(file, 'dates-ambiguous', 0)

    if (dateColumnUsed && order === 'mixed') report(file, 'dates-mixed', 0)
    const places = new Map<string, number>()

    const quantityUnit =
      file.columns.find((c) => c.target === 'quantity')?.unit ?? null

    file.rows.forEach((row, i) => {
      const n = i + 1
      const oldId = cell(file, row, 'oldId').at(0) ?? null
      const key = oldId ? `${file.id}:${valueKey(oldId)}` : `${file.id}:#${n}`

      if (oldId && movedIds.get(oldIdKey(file.kind, oldId)) !== key) return

      if (knownAs(key)) {
        alreadyIn += 1

        return
      }

      // Not guessed: the row waits for the person, who adds it as new or
      // leaves it out.
      const label = oldId ?? cell(file, row, 'name').at(0) ?? ''

      if (sameName.has(key)) report(file, 'same-name', n, label)
      else if ((matches.get(key)?.length ?? 0) > 1)
        report(file, 'match-unclear', n, label)

      let name =
        cell(file, row, 'name').at(0) ??
        (file.kind === 'storage'
          ? placePath(cell(file, row, 'storagePlace'))
          : null) ??
        cell(file, row, 'email').at(0) ??
        ''

      if (!name) {
        const fix = report(file, 'no-name', n)

        if (fix === 'use-old-id-as-name' && oldId) name = oldId
      }

      const item: PlannedItem = {
        key,
        fileId: file.id,
        row: n,
        kind: file.kind,
        oldId,
        name,
      }

      for (const target of ['type', 'role'] as const) {
        const value = cell(file, row, target)[0]

        if (!value) continue
        const choice = context.choices.get(choiceKey(target, value))

        if (!choice) report(file, 'value-unmatched', n, value)
        else if (choice.kind !== 'leave-empty') item[target] = choice
      }

      for (const target of ['project', 'firstMadeBy'] as const) {
        const value = cell(file, row, target)[0]

        if (!value) continue
        const linkKind = LINK_TARGETS[target]
        const choice = context.choices.get(choiceKey(target, value))
        const moved = linkKind ? resolveLink(linkKind, value) : undefined

        if (choice && choice.kind !== 'leave-empty') {
          item[target] = choice
          links += 1
        } else if (!choice && moved) {
          item[target] = moved
          links += 1
        } else if (!choice) report(file, 'value-unmatched', n, value)
      }

      const placeParts = cell(file, row, 'storagePlace').flatMap(splitPlace)

      if (placeParts.length && file.kind !== 'storage') {
        item.storagePlace = placeParts
        links += 1
        const path = valueKey(placeParts.join(' › '))

        const hasPosition = file.columns.some(
          (c, idx) =>
            c.target === 'storagePlace' &&
            /position|well|slot/i.test(file.headers[idx] ?? ''),
        )

        if (hasPosition) {
          if (places.has(path))
            report(file, 'place-taken', n, placeParts.join(' › '))
          places.set(path, n)
        }
      } else if (placeParts.length) item.storagePlace = placeParts

      const quantityText = cell(file, row, 'quantity').at(0)

      if (quantityText) {
        const read = readQuantity(quantityText, quantityUnit ?? '')

        if (read.ok && (quantityUnit || !read.converted))
          item.quantity = { value: read.value, unit: quantityUnit ?? '' }
        else
          report(
            file,
            read.ok || read.reason === 'not-a-number'
              ? 'quantity-unreadable'
              : 'quantity-wrong-unit',
            n,
            quantityText,
          )
      }

      const dateText = cell(file, row, 'firstMadeOn').at(0)

      if (dateText && order !== 'ambiguous' && order !== 'mixed') {
        const date = readDate(dateText, order)

        if (date) item.firstMadeOn = date
        else report(file, 'date-unreadable', n, dateText)
      }

      const parent = cell(file, row, 'madeFrom').at(0)

      if (parent) {
        const moved = resolveLink('samples', parent)

        if (moved?.kind === 'former-member') {
          report(file, 'parent-missing', n, parent)
        } else if (moved) {
          item.madeFrom = moved
          links += 1
        } else {
          const fix = report(file, 'parent-missing', n, parent)

          if (fix === 'keep-parent-as-note')
            item.madeFrom = { kind: 'note', text: parent }
        }
      }

      for (const target of [
        'barcode',
        'email',
        'description',
        'notes',
      ] as const) {
        const value = cell(file, row, target).join('; ')

        if (value) item[target] = value
      }

      items.push(item)
    })
  }

  const ordered = parentsFirst(items, (item) => {
    const file = files.find((f) => f.id === item.fileId)

    if (file) report(file, 'parent-loop', item.row, item.oldId ?? item.name)
  })

  // A row is ready when it has no problem left without a fix.
  const blocked = new Set<string>()

  for (const problem of problems.values()) {
    const fix = context.fixes.get(fixKey(problem.fileId, problem.code))

    if (fix) continue

    for (const row of problem.rows) blocked.add(`${problem.fileId}:${row}`)
  }

  const fileWide = [...problems.values()].filter(
    (p) => p.rows.length === 0 && !context.fixes.get(fixKey(p.fileId, p.code)),
  )

  const blockedFiles = new Set(fileWide.map((p) => p.fileId))

  const ready = ordered.filter((item) => {
    const id = `${item.fileId}:${item.row}`

    return (
      !leftOutRows.has(id) && !blocked.has(id) && !blockedFiles.has(item.fileId)
    )
  })

  const needYou = ordered.filter((item) => {
    const id = `${item.fileId}:${item.row}`

    return (
      !leftOutRows.has(id) && (blocked.has(id) || blockedFiles.has(item.fileId))
    )
  }).length

  return {
    items: ready,
    files: [],
    alreadyIn,
    problems: [...problems.values()],
    leftOut: leftOutRows.size,
    needYou,
    links,
    tooMany: ready.length > MOVE_ITEM_LIMIT,
  }
}

/**
 * Order items so a parent is always saved before the samples made from it.
 * Kinds keep their move order; a loop of parents is reported and broken.
 */
export function parentsFirst(
  items: readonly PlannedItem[],
  onLoop: (item: PlannedItem) => void,
): PlannedItem[] {
  const byKey = new Map(items.map((item) => [item.key, item]))
  const done = new Set<string>()
  const visiting = new Set<string>()
  const out: PlannedItem[] = []

  const visit = (item: PlannedItem) => {
    if (done.has(item.key)) return

    if (visiting.has(item.key)) {
      onLoop(item)
      item.madeFrom =
        item.madeFrom?.kind === 'moved'
          ? { kind: 'note', text: item.oldId ?? item.name }
          : item.madeFrom

      return
    }

    visiting.add(item.key)

    const parent =
      item.madeFrom?.kind === 'moved' ? byKey.get(item.madeFrom.key) : undefined

    if (parent && parent.kind === item.kind) visit(parent)
    visiting.delete(item.key)
    done.add(item.key)
    out.push(item)
  }

  const sorted = [...items].sort(
    (a, b) => moveOrder(a.kind) - moveOrder(b.kind),
  )

  for (const item of sorted) visit(item)

  return out
}

/** Distinct values that need a choice, per matched target, across all files. */
export function valuesToMatch(
  files: readonly MoveFile[],
): Map<MoveTarget, string[]> {
  const out = new Map<MoveTarget, string[]>()

  for (const file of files)
    file.columns.forEach((column, i) => {
      if (
        !MATCHED_TARGETS.has(column.target) ||
        column.target === 'storagePlace'
      )
        return
      const list = out.get(column.target) ?? []

      for (const row of file.rows) {
        const value = (row.at(i) ?? '').trim()

        if (value) list.push(value)
      }

      out.set(column.target, list)
    })

  return out
}
