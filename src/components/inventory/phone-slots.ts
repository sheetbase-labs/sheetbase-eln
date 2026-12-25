/** Buttons, tick boxes and menus: they sit at the end of a phone row. */
const CONTROL_IDS = new Set([
  'actions',
  'menu',
  'remove',
  'move',
  'download',
  'revoke',
  'release',
  'retry',
  'runNow',
  'save',
  'select',
  'shown',
  'test',
])

/** Of those, the ones that say something as well: they are always in view. */
const TICK_IDS = new Set(['select', 'shown', 'on'])

const STATUS_IDS = ['status', 'state', 'lifecycle', 'quality']

const ID_IDS = new Set(['identifier', 'number', 'id', 'reference'])

/** A leading time says when a row happened, not what it is. */
const TIME_IDS = new Set(['when', 'time', 'date', 'started', 'submitted'])

/** Who did it is a detail of a row about what was done. */
const ACTOR_IDS = new Set(['who', 'actor', 'by'])

/** How many facts follow the ID on the second line of a list row. */
const FACTS = 2

export type PhonePart = 'name' | 'status' | 'fact' | 'control' | 'skip'

export type Slots = {
  id?: string
  name?: string
  status?: string
  facts: string[]
  ticks: string[]
  controls: string[]
}

type SlotColumn = {
  id: string
  meta?: { grow?: boolean; phone?: PhonePart }
}

/** In a table inside a record the first column that names the row leads it. */
function leadOf(columns: readonly SlotColumn[]): string | undefined {
  const named = columns.find(
    ({ id }) => !ID_IDS.has(id) && !TIME_IDS.has(id) && !ACTOR_IDS.has(id),
  )

  return (named ?? columns.at(0))?.id
}

/** The facts a list asked for come first, then the columns in their order. */
function firstFacts(columns: readonly SlotColumn[], facts: readonly string[]) {
  const known = new Set(facts)

  const asked = columns.flatMap((c) =>
    c.meta?.phone === 'fact' && known.has(c.id) ? [c.id] : [],
  )

  const first = new Set(asked)
  const others = facts.filter((id) => !first.has(id))

  return [...asked, ...others].slice(0, FACTS)
}

/**
 * Which column plays which part on a phone row. A column can say so itself
 * with `meta.phone`; otherwise it follows from the columns.
 *
 * In a list the first column is the ID, the one marked `grow` (or else the
 * second) is the name, and two more that have something to say are the facts:
 * the rest is one tap away. A table inside a record opens nothing, so there
 * (`all`) every other column is a fact.
 */
export function phoneSlots(
  columns: readonly SlotColumn[],
  has: (columnId: string) => boolean,
  all = false,
): Slots {
  const said = (part: PhonePart) =>
    columns.find((c) => c.meta?.phone === part)?.id

  const isControl = (c: SlotColumn) =>
    c.meta?.phone === 'control' ||
    (c.meta?.phone === undefined && CONTROL_IDS.has(c.id))

  const controls = columns.flatMap((c) => (isControl(c) ? [c.id] : []))

  const ids = columns.filter(
    (c) => c.id !== '__bulk' && c.meta?.phone !== 'skip' && !isControl(c),
  )

  const name =
    said('name') ??
    ids.find((c) => c.meta?.grow)?.id ??
    (all ? leadOf(ids) : (ids.at(1) ?? ids.at(0))?.id)

  const status =
    said('status') ??
    ids.find((c) => STATUS_IDS.includes(c.id) && c.id !== name)?.id

  const first = ids.at(0)?.id
  const leads = first !== undefined && (!all || ID_IDS.has(first))
  const id = leads && first !== name ? first : undefined

  const facts = ids.flatMap((c) =>
    c.id !== id && c.id !== name && c.id !== status && (all || has(c.id))
      ? [c.id]
      : [],
  )

  return {
    id,
    name,
    status,
    facts: all ? facts : firstFacts(columns, facts),
    ticks: controls.filter((control) => TICK_IDS.has(control)),
    controls: controls.filter((control) => !TICK_IDS.has(control)),
  }
}
