export const HEADER_FIELD_LIMIT = 4

export function headerFieldsOf<
  T extends { showInHeader?: boolean; displayOrder: number; lifecycle: string },
>(fields: readonly T[]): T[] {
  return fields
    .filter((field) => field.showInHeader && field.lifecycle !== 'retired')
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .slice(0, HEADER_FIELD_LIMIT)
}

export function headerFieldCount(
  fields: readonly { show_in_header?: boolean; lifecycle: string }[],
): number {
  return fields.filter(
    (field) => field.show_in_header && field.lifecycle !== 'retired',
  ).length
}

export function withHeaderFacts<T>(own: readonly T[], fallback: readonly T[]) {
  return [...own, ...fallback].slice(0, HEADER_FIELD_LIMIT)
}
