import { z } from 'zod'

import { assistantToolsFrom } from '#/lib/operations/descriptor'

import { VOCABULARY_OPERATIONS } from './operations'

export const UNIT_CREATE_TOOL = 'sheetbase.unit.create'
export const UNIT_UPDATE_TOOL = 'sheetbase.unit.update'
export const UNIT_DELETE_TOOL = 'sheetbase.unit.delete'
export const STORAGE_TYPE_CREATE_TOOL = 'sheetbase.storage_unit_type.create'
export const STORAGE_TYPE_RENAME_TOOL = 'sheetbase.storage_unit_type.rename'
export const STORAGE_TYPE_DELETE_TOOL = 'sheetbase.storage_unit_type.delete'

export const VOCABULARY_PROPOSE_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(VOCABULARY_OPERATIONS, 'propose')

export type VocabularyProposeToolName =
  | typeof UNIT_CREATE_TOOL
  | typeof UNIT_UPDATE_TOOL
  | typeof UNIT_DELETE_TOOL
  | typeof STORAGE_TYPE_CREATE_TOOL
  | typeof STORAGE_TYPE_RENAME_TOOL
  | typeof STORAGE_TYPE_DELETE_TOOL

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

const symbol = z
  .string()
  .min(1)
  .max(40)
  .describe('How the unit is written, such as vial.')

const kind = z
  .string()
  .min(1)
  .max(60)
  .describe('Its kind, such as mass, volume or count.')

const factor = z
  .number()
  .positive()
  .describe('How many of the kind’s base unit one of these is.')

const ucum = z
  .string()
  .regex(/^\S{1,60}$/)
  .describe('The unit’s UCUM code, such as mg/mL. Only when it has one.')

const aliases = z.array(z.string().min(1).max(40)).max(20)

const unitRef = z
  .string()
  .min(1)
  .max(60)
  .describe('The unit, by its symbol, one you added.')

const typeRef = z
  .string()
  .min(1)
  .max(80)
  .describe('The storage unit type, by its name or key, one you added.')

export const proposeUnitCreateSchema = z.strictObject({
  title,
  summary,
  symbol,
  dimension: kind,
  factor,
  aliases: aliases.optional(),
  ucum: ucum.optional(),
})

export const proposeUnitUpdateSchema = z.strictObject({
  title,
  summary,
  unit: unitRef,
  symbol: symbol.optional(),
  dimension: kind.optional(),
  factor: factor.optional(),
  aliases: aliases.optional().describe('The whole new list of spellings.'),
  ucum: ucum.optional(),
})

export const proposeUnitDeleteSchema = z.strictObject({
  title,
  summary,
  unit: unitRef,
})

export const proposeStorageTypeCreateSchema = z.strictObject({
  title,
  summary,
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,39}$/)
    .describe('Lower-case letters, digits, - and _, starting with a letter.'),
  label: z.string().min(1).max(80).describe('What people see.'),
})

export const proposeStorageTypeRenameSchema = z.strictObject({
  title,
  summary,
  type: typeRef,
  label: z.string().min(1).max(80).describe('The new name.'),
})

export const proposeStorageTypeDeleteSchema = z.strictObject({
  title,
  summary,
  type: typeRef,
})

export type VocabularyAction =
  | {
      kind: 'unit.create'
      symbol: string
      dimension: string
      factor: number
      aliases: string[]
      ucum?: string
    }
  | {
      kind: 'unit.update'
      unitId: string
      fields: {
        p_symbol?: string
        p_dimension?: string
        p_factor?: number
        p_aliases?: string[]
        p_ucum?: string
      }
    }
  | { kind: 'unit.delete'; unitId: string }
  | { kind: 'storage_unit_type.create'; key: string; label: string }
  | { kind: 'storage_unit_type.rename'; typeId: string; label: string }
  | { kind: 'storage_unit_type.delete'; typeId: string }

const KINDS: readonly string[] = [
  'unit.create',
  'unit.update',
  'unit.delete',
  'storage_unit_type.create',
  'storage_unit_type.rename',
  'storage_unit_type.delete',
]

export function isVocabularyAction(action: {
  kind: string
}): action is VocabularyAction {
  return KINDS.includes(action.kind)
}
