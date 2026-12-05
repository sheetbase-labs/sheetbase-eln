import type { PickerOption } from './entity-picker'

const norm = (s: string) => s.toLowerCase()

export function filterPickerOptions(
  options: PickerOption[],
  query: string,
  active: Record<string, string[]>,
): PickerOption[] {
  const terms = norm(query).split(/\s+/).filter(Boolean)

  const activeSets = new Map(
    Object.entries(active)
      .filter(([, values]) => values.length > 0)
      .map(([key, values]) => [key, new Set(values)] as const),
  )

  return options.filter((o) => {
    for (const [key, values] of activeSets) {
      const v = o.facets?.[key]

      if (!v || !values.has(v)) return false
    }

    if (!terms.length) return true

    const hay = norm(
      [
        o.identifier,
        o.label,
        o.detail,
        ...(o.keywords ?? []),
        ...Object.values(o.facets ?? {}),
      ]
        .filter(Boolean)
        .join(' '),
    )

    return terms.every((term) => hay.split(term).length > 1)
  })
}
