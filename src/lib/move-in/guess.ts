import { importHeaderUnit } from '#/lib/import-mapping'

import { KIND_TARGETS, MOVE_KINDS } from './kinds'
import type { MoveKind, MoveTarget } from './kinds'

const normalise = (text: string): string =>
  text
    .toLowerCase()
    .replace(/(?:\(([^()]+)\)|\[([^[\]]+)\])\s*$/, '')
    .replace(/[_\-./#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Header words that point at each target, most specific first. */
const HEADER_WORDS: readonly [MoveTarget, readonly string[]][] = [
  [
    'oldId',
    [
      'sample id',
      'id',
      'old id',
      'legacy id',
      'sys id',
      'record id',
      'item id',
      'plasmid id',
      'reagent id',
      'project id',
      'user id',
      'identifier',
      'code',
      'ref',
    ],
  ],
  [
    'madeFrom',
    [
      'parent',
      'parent id',
      'parent sample',
      'derived from',
      'made from',
      'source sample',
      'origin',
    ],
  ],
  ['email', ['email', 'e mail', 'email address', 'mail']],
  [
    'firstMadeBy',
    [
      'owner',
      'created by',
      'creator',
      'author',
      'made by',
      'user',
      'added by',
      'prepared by',
      'scientist',
    ],
  ],
  [
    'firstMadeOn',
    [
      'created',
      'date created',
      'created at',
      'created on',
      'creation date',
      'date',
      'made on',
      'prepared on',
      'date added',
      'added',
    ],
  ],
  [
    'storagePlace',
    [
      'location',
      'storage',
      'storage location',
      'freezer',
      'box',
      'position',
      'rack',
      'shelf',
      'well',
      'place',
      'stored in',
      'path',
    ],
  ],
  [
    'storageKind',
    [
      'storage type',
      'equipment',
      'equipment type',
      'container type',
      'location type',
    ],
  ],
  ['temperature', ['temperature', 'temp', 'storage temperature']],
  [
    'quantity',
    ['volume', 'quantity', 'qty', 'amount', 'mass', 'weight', 'vol'],
  ],
  ['barcode', ['barcode', 'bar code', 'tube barcode', '2d barcode', 'label']],
  [
    'type',
    [
      'type',
      'sample type',
      'kind',
      'category',
      'class',
      'material type',
      'reagent type',
    ],
  ],
  ['project', ['project', 'project name', 'study', 'programme', 'program']],
  ['role', ['role', 'access', 'permission', 'group role']],
  ['description', ['description', 'summary', 'purpose', 'aim']],
  ['notes', ['notes', 'note', 'comment', 'comments', 'remarks']],
  [
    'name',
    [
      'name',
      'sample name',
      'title',
      'full name',
      'plasmid name',
      'reagent name',
      'project name',
      'display name',
    ],
  ],
]

/** The parts of a storage place a file may split across several columns. */
const PLACE_PARTS = [
  'freezer',
  'room',
  'shelf',
  'rack',
  'drawer',
  'box',
  'position',
  'well',
  'slot',
]

export function isPlacePart(header: string): boolean {
  return PLACE_PARTS.includes(normalise(header))
}

function scoreHeader(header: string, target: MoveTarget): number {
  const h = normalise(header)
  const words = HEADER_WORDS.find(([t]) => t === target)?.[1] ?? []

  if (words.includes(h)) return 3

  if (
    words.some(
      (w) => w.length > 3 && (h.startsWith(`${w} `) || h.endsWith(` ${w}`)),
    )
  )
    return 2

  return 0
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T].*)?$/

function looksLike(target: MoveTarget, values: readonly string[]): boolean {
  const filled = values.filter((v) => v.trim() !== '')

  if (!filled.length) return false

  const share = (test: (v: string) => boolean) =>
    filled.filter(test).length / filled.length >= 0.8

  if (target === 'email') return share((v) => EMAIL.test(v.trim()))

  if (target === 'firstMadeOn') return share((v) => DATE.test(v.trim()))

  return false
}

export interface ColumnGuess {
  header: string
  target: MoveTarget
  /** The unit named in the header, such as µL in "Volume (uL)". */
  unit: string | null
}

/**
 * Guess where each column goes. Each target is given to one column only, the
 * best-scoring one; a column that names a part of a storage place (Freezer,
 * Rack, Box, Position) joins the storage place with the others. A column that
 * is empty in every row is left out.
 */
export function guessColumns(
  kind: MoveKind,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): ColumnGuess[] {
  const allowed = KIND_TARGETS[kind]
  const column = (i: number) => rows.map((row) => row[i] ?? '')

  const candidates = headers.flatMap((header, index) =>
    allowed
      .filter((t) => t !== 'skip')
      .map((target) => ({
        index,
        target,
        score:
          scoreHeader(header, target) +
          (looksLike(target, column(index)) ? 2 : 0),
      }))
      .filter((c) => c.score > 0),
  )

  candidates.sort((a, b) => b.score - a.score || a.index - b.index)
  const taken = new Map<number, MoveTarget>()
  const used = new Set<MoveTarget>()

  for (const c of candidates) {
    if (taken.has(c.index) || used.has(c.target)) continue
    taken.set(c.index, c.target)
    used.add(c.target)
  }

  const placeAllowed = allowed.includes('storagePlace')

  // A file of projects often names its one column "Project": with no better
  // guess, the first column that holds text is the name. Not where an old ID
  // was found (the check offers it as the name) or for storage, whose name is
  // its place.
  if (
    kind !== 'people' &&
    kind !== 'storage' &&
    allowed.includes('name') &&
    !used.has('name') &&
    !used.has('oldId')
  ) {
    const first = headers.findIndex(
      (_, i) => !taken.has(i) && column(i).some((v) => v.trim() !== ''),
    )

    if (first >= 0) taken.set(first, 'name')
  }

  return headers.map((header, index) => {
    const empty = column(index).every((v) => v.trim() === '')
    let target: MoveTarget = taken.get(index) ?? 'skip'

    if (placeAllowed && isPlacePart(header)) target = 'storagePlace'

    if (empty) target = 'skip'

    return { header, target, unit: importHeaderUnit(header) }
  })
}

const FILE_WORDS: Readonly<Record<MoveKind, readonly string[]>> = {
  people: ['user', 'users', 'people', 'members', 'staff', 'team'],
  storage: [
    'freezer',
    'freezers',
    'storage',
    'locations',
    'boxes',
    'equipment',
  ],
  projects: ['project', 'projects', 'studies'],
  registry: [
    'plasmid',
    'plasmids',
    'strain',
    'strains',
    'cell line',
    'cell lines',
    'antibodies',
    'registry',
    'constructs',
    'oligos',
    'primers',
  ],
  samples: ['sample', 'samples', 'specimens', 'aliquots', 'tubes', 'inventory'],
  materials: [
    'reagent',
    'reagents',
    'materials',
    'chemicals',
    'consumables',
    'stock',
  ],
}

/**
 * Guess what a file holds from its name and columns. People have emails,
 * storage has places but no names, samples have quantities or parents.
 */
export function guessKind(
  fileName: string,
  headers: readonly string[],
): MoveKind {
  const name = normalise(fileName.replace(/\.[a-z0-9]+$/i, ''))

  const byName = MOVE_KINDS.find((kind) =>
    FILE_WORDS[kind].some((w) => new RegExp(`(^| )${w}( |$)`).test(name)),
  )

  if (byName) return byName

  const has = (target: MoveTarget) =>
    headers.some(
      (h) =>
        scoreHeader(h, target) > 0 ||
        (target === 'storagePlace' && isPlacePart(h)),
    )

  if (has('email')) return 'people'

  if (has('storagePlace') && !has('name')) return 'storage'

  if (has('madeFrom') || (has('quantity') && has('storagePlace')))
    return 'samples'

  if (has('quantity')) return 'materials'

  return 'samples'
}
