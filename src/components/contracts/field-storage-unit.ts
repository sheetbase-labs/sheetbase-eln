import type { FieldQuantityDefinition } from '#/lib/field-definition'

export function storageUnitOf(
  quantity: FieldQuantityDefinition | null | undefined,
): string | null {
  const unit = quantity?.storageUnit

  return unit !== undefined && unit !== '' ? unit : null
}
