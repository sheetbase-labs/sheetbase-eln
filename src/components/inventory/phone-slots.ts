/** Columns that never go on a phone row: tick boxes and row actions. */
const SKIP = new Set(['__bulk', 'actions', 'menu'])

const STATUS_IDS = ['status', 'state', 'lifecycle', 'quality']

/** How many facts follow the ID on the second line. */
const FACTS = 2

export type Slots = {
  id?: string
  name?: string
  status?: string
  facts: string[]
}

/**
 * Which column plays which part on a phone row. The first column is the ID,
 * the column marked `grow` (or else the second) is the name, a column called
 * status is the status, and the next columns that have something to say are
 * the facts. Lists do not describe a phone layout; they get it from this.
 */
export function phoneSlots(
  columns: readonly { id: string; meta?: { grow?: boolean } }[],
  has: (columnId: string) => boolean,
): Slots {
  const ids = columns.filter((c) => !SKIP.has(c.id))
  const status = ids.find((c) => STATUS_IDS.includes(c.id))?.id
  const first = ids.at(0)?.id
  const name = (ids.find((c) => c.meta?.grow) ?? ids.at(1) ?? ids.at(0))?.id

  const id = first && first !== name ? first : undefined

  const facts = ids
    .flatMap((c) =>
      c.id !== id && c.id !== name && c.id !== status && has(c.id)
        ? [c.id]
        : [],
    )
    .slice(0, FACTS)

  return { id, name, status, facts }
}
