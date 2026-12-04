const GAP = 12

const MORE_WIDTH = 64

const SLACK = 4

export function visibleTabIndexes(
  widths: readonly number[],
  available: number,
  activeIndex: number,
): number[] {
  const all = widths.map((_, index) => index)

  const span = (indexes: number[]) =>
    indexes.reduce((sum, index) => sum + (widths[index] ?? 0), 0) +
    GAP * Math.max(indexes.length - 1, 0)

  if (span(all) <= available) return all

  for (let keep = widths.length - 1; keep >= 1; keep -= 1) {
    const head = all.slice(0, keep)

    const row =
      activeIndex >= keep ? [...head.slice(0, keep - 1), activeIndex] : head

    if (span(row) + GAP + MORE_WIDTH + SLACK <= available) return row
  }

  return activeIndex >= 0 ? [activeIndex] : [0]
}
