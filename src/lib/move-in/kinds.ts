/**
 * What a lab can bring over from another system, and the order a move brings
 * it in so that every link points at something already there: people before
 * the things they made, storage before what is stored, projects before what
 * belongs to them, registry entries before the samples made from them.
 */
export const MOVE_KINDS = [
  'people',
  'storage',
  'projects',
  'registry',
  'samples',
  'materials',
] as const

export type MoveKind = (typeof MOVE_KINDS)[number]

/** Where a column of a moved-in file goes. */
export type MoveTarget =
  | 'name'
  | 'oldId'
  | 'email'
  | 'role'
  | 'description'
  | 'storagePlace'
  | 'storageKind'
  | 'temperature'
  | 'project'
  | 'type'
  | 'quantity'
  | 'barcode'
  | 'madeFrom'
  | 'firstMadeOn'
  | 'firstMadeBy'
  | 'notes'
  | 'skip'

/** Targets whose values are matched once per different value, not per row. */
export const MATCHED_TARGETS: ReadonlySet<MoveTarget> = new Set([
  'type',
  'firstMadeBy',
  'storagePlace',
  'project',
  'role',
  'storageKind',
])

/** Targets that point at another moved-in item by its old ID or name. */
export const LINK_TARGETS: Readonly<Partial<Record<MoveTarget, MoveKind>>> = {
  madeFrom: 'samples',
  project: 'projects',
  firstMadeBy: 'people',
  storagePlace: 'storage',
}

export const KIND_TARGETS: Readonly<Record<MoveKind, readonly MoveTarget[]>> = {
  people: ['name', 'email', 'role', 'oldId', 'skip'],
  storage: ['storagePlace', 'storageKind', 'temperature', 'oldId', 'skip'],
  projects: [
    'name',
    'oldId',
    'description',
    'firstMadeOn',
    'firstMadeBy',
    'skip',
  ],
  registry: [
    'name',
    'oldId',
    'type',
    'project',
    'description',
    'firstMadeOn',
    'firstMadeBy',
    'notes',
    'skip',
  ],
  samples: [
    'name',
    'oldId',
    'type',
    'quantity',
    'storagePlace',
    'barcode',
    'madeFrom',
    'project',
    'firstMadeOn',
    'firstMadeBy',
    'notes',
    'skip',
  ],
  materials: [
    'name',
    'oldId',
    'type',
    'quantity',
    'storagePlace',
    'barcode',
    'firstMadeOn',
    'firstMadeBy',
    'notes',
    'skip',
  ],
}

/** Every kind except people needs a name; people need an email or a name. */
export const REQUIRED_TARGETS: Readonly<
  Record<MoveKind, readonly MoveTarget[]>
> = {
  people: ['name'],
  storage: ['storagePlace'],
  projects: ['name'],
  registry: ['name'],
  samples: ['name'],
  materials: ['name'],
}

export function moveOrder(kind: MoveKind): number {
  return MOVE_KINDS.indexOf(kind)
}

/** The most items one move brings in. See the move-in plan for why. */
export const MOVE_ITEM_LIMIT = 50_000

/** Items saved in one short transaction while a move runs. */
export const MOVE_BATCH_SIZE = 500

/**
 * Rows a moved-in data file may hold, as any import into a dataset from the
 * lakehouse or a connector: bigger tables stay in the lakehouse.
 */
export const MOVE_DATA_FILE_ROWS = 3_000

/** Files that come in whole, each as one item, after every other kind. */
export const FILE_KINDS = ['notebooks', 'datafiles'] as const

export type FileKind = (typeof FILE_KINDS)[number]
