export const nameSorts = ['Name', 'ID'] as const

export type NameSort = (typeof nameSorts)[number]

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

export function hiddenCount(inTab: number | undefined, shown: number) {
  return inTab == null ? 0 : Math.max(0, inTab - shown)
}
