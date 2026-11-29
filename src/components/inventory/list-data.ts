/** The sorts a list offers when it has no dates or counts of its own. */
export const nameSorts = ['Name', 'ID'] as const

export type NameSort = (typeof nameSorts)[number]

/** A copy ordered by name or identifier, with numbers in natural order. */
export function sortByName<T>(
  rows: readonly T[],
  sort: NameSort,
  name: (row: T) => string,
  id: (row: T) => string,
): T[] {
  const key = sort === 'ID' ? id : name

  return [...rows].sort((a, b) =>
    key(a).localeCompare(key(b), 'en-GB', { numeric: true }),
  )
}

/** How many rows a search or filter hides from the tab in view. */
export function hiddenCount(inTab: number | undefined, shown: number) {
  return inTab == null ? 0 : Math.max(0, inTab - shown)
}
