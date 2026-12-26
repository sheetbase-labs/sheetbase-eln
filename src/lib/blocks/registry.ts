import { t } from '#/copy'
import type { IconName } from '#/components/icons'
import {
  BLOCK_DECLARATIONS,
  CALCULATOR_PICKER_TYPE,
  EXTRA_PICKER_OPTIONS,
} from './declarations'
import type { BlockDeclaration, BlockGroupId } from './declarations'

export { CALCULATOR_PICKER_TYPE }

export type { BlockGroupId }

export type BlockType = (typeof BLOCK_DECLARATIONS)[number]['type']

export const BLOCK_TYPES: readonly BlockType[] = BLOCK_DECLARATIONS.map(
  (declaration) => declaration.type,
)

const BLOCK_TYPE_INDEX: Record<string, true> = Object.fromEntries(
  BLOCK_TYPES.map((type) => [type, true as const]),
)

export function isBlockType(value: string): value is BlockType {
  return Object.hasOwn(BLOCK_TYPE_INDEX, value)
}

export interface BlockPickerOption {
  type: string
  label: string
  description: string
  icon: IconName
  group: BlockGroupId
  aliases: readonly string[]
  /** At the top of the / menu. */
  common?: boolean
}

export const BLOCK_PICKER_GROUPS: readonly {
  id: BlockGroupId
  label: string
}[] = [
  { id: 'structure', label: t('notebook.blockRegistry.label') },
  { id: 'writing', label: t('notebook.blockRegistry.writingLabel') },
  { id: 'evidence', label: t('notebook.blockRegistry.filesAndFiguresLabel') },

  { id: 'sign', label: t('notebook.blockRegistry.signAndAttachLabel') },
]

export const BLOCK_PICKER_OPTIONS: readonly BlockPickerOption[] = [
  ...BLOCK_DECLARATIONS.flatMap((declaration: BlockDeclaration) =>
    declaration.picker
      ? [{ ...declaration.picker, type: declaration.type }]
      : [],
  ),
  ...EXTRA_PICKER_OPTIONS,
]
  .sort((a, b) => a.order - b.order)
  .map(({ type, label, description, icon, group, aliases }) => ({
    type,
    label,
    description,
    icon,
    group,
    aliases,
  }))

export type BlockDescriptor = Omit<BlockDeclaration, 'type' | 'picker'>

export const BLOCK_DESCRIPTORS = Object.fromEntries(
  BLOCK_DECLARATIONS.map(
    (declaration) => [declaration.type, declaration] as const,
  ),
)

export function blockDescriptor(type: string): BlockDescriptor | undefined {
  return isBlockType(type) ? BLOCK_DESCRIPTORS[type] : undefined
}

export function isEditableBlockType(type: string): boolean {
  return blockDescriptor(type)?.editable === true
}

export function editableBlockTypes(): readonly BlockType[] {
  return BLOCK_TYPES.filter((type) => BLOCK_DESCRIPTORS[type].editable)
}

export function defaultPayloadFor(
  type: string,
): ReturnType<BlockDescriptor['defaultPayload']> {
  return blockDescriptor(type)?.defaultPayload() ?? {}
}

export function summarizeBlockPayload(
  type: string,
  payload: Parameters<NonNullable<BlockDescriptor['summary']>>[0],
): string {
  const summary = blockDescriptor(type)?.summary

  return summary ? summary(payload) : JSON.stringify(payload, null, 2)
}
