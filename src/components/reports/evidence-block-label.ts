import { BLOCK_PICKER_OPTIONS } from '#/lib/blocks/registry'

export function blockLabel(type: string): string {
  return BLOCK_PICKER_OPTIONS.find((o) => o.type === type)?.label ?? type
}
