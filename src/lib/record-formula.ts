import { z } from 'zod'

import { fieldDefinitionFromModelField } from './field-definition'
import type {
  FieldDefinition,
  FieldQuantityDefinition,
} from './field-definition'
import { evaluateSheetCalculation } from './sheet-calculation-evaluate'
import { inferCalculationQuantity } from './sheet-calculation'
import type { SheetCalculationInput } from './sheet-calculation'

/**
 * A formula field on a record model. The formula reads the other fields of the
 * same record by name, in square brackets: `=[mass_g]/[volume_ml]`. The answer
 * is stored with the record's other values, so it sorts, filters and exports
 * like any of them. Nobody types it.
 */
export const RECORD_FORMULA_MAX_LENGTH = 500

export const RECORD_FORMULA_RESULT_TYPES = [
  'integer',
  'decimal',
  'text',
] as const

const FIELD_REFERENCE = /\[([a-z][a-z0-9_]*)\]/g

export interface RecordFormulaField {
  id: string
  name: string
  label: string
  logicalType: string
  nullable: boolean
  quantity: FieldQuantityDefinition | null
  unit: unknown
  validation: Record<string, z.core.util.JSONType>
  cardinality: 'one' | 'many'
}

export interface RecordFormulaSnapshot {
  recordId: string
  locked: boolean
  held: boolean
  inputsHash: string
  customFields: Record<string, z.core.util.JSONType>
  fields: RecordFormulaField[]
}

export const recordFormulaSnapshotSchema: z.ZodType<RecordFormulaSnapshot> =
  z.object({
    recordId: z.string(),
    locked: z.boolean(),
    held: z.boolean(),
    inputsHash: z.string(),
    customFields: z.record(z.string(), z.json()),
    fields: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        label: z.string(),
        logicalType: z.string(),
        nullable: z.boolean(),
        quantity: z
          .object({
            kind: z.string(),
            dimension: z.string(),
            storageUnit: z.string(),
            allowedInputUnits: z.array(z.string()).optional(),
            preferredDisplayUnit: z.string().optional(),
          })
          .nullable(),
        unit: z.unknown(),
        validation: z.record(z.string(), z.json()),
        cardinality: z.enum(['one', 'many']),
      }),
    ),
  })

/** What one calculated field came to, for the person looking at the record. */
export type RecordFormulaOutcome =
  | { status: 'value' }
  | { status: 'blank'; message: string }
  | { status: 'error'; message: string }

export interface RecordFormulaComputation {
  values: Record<string, string | number | null>
  results: Record<string, RecordFormulaOutcome>
}

export function recordFormulaOf(field: {
  validation: Record<string, z.core.util.JSONType>
}): string | null {
  const formula = z.string().safeParse(field.validation.formula)

  return formula.success ? formula.data : null
}

export function isRecordFormulaField(field: {
  validation: Record<string, z.core.util.JSONType>
}): boolean {
  return recordFormulaOf(field) !== null
}

/** The field names a formula reads, in order of first use. */
export function recordFormulaReferences(formula: string): string[] {
  const names = new Set<string>()

  for (const match of withoutQuotedText(formula).matchAll(FIELD_REFERENCE))
    names.add(match[1])

  return [...names]
}

// Text in double quotes is part of the answer, not a field to read.
function withoutQuotedText(formula: string): string {
  return formula.replace(/"(?:[^"]|"")*"/g, '""')
}

function toSheetSource(formula: string, names: readonly string[]): string {
  return formula.replace(
    /"(?:[^"]|"")*"|\[([a-z][a-z0-9_]*)\]/g,
    (match: string, name: string | undefined) => {
      if (name === undefined) return match

      return `${columnLetter(names.indexOf(name))}1`
    },
  )
}

function columnLetter(index: number): string {
  let n = index
  let letters = ''

  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters
    n = Math.floor(n / 26) - 1
  } while (n >= 0)

  return letters
}

function definitionOf(field: RecordFormulaField): FieldDefinition {
  return fieldDefinitionFromModelField({
    id: field.id,
    fieldName: field.name,
    label: field.label,
    description: null,
    logicalType: z
      .enum([
        'text',
        'integer',
        'decimal',
        'boolean',
        'date',
        'timestamp',
        'time',
        'duration',
        'well',
        'person',
        'category',
        'reference',
      ])
      .catch('text')
      .parse(field.logicalType),
    nullable: field.nullable,
    defaultValue: null,
    unit: field.unit,
    quantity: field.quantity,
    validation: field.validation,
    cardinality: field.cardinality,
    lifecycle: 'active',
    options: [],
  })
}

const READABLE_TYPES = ['integer', 'decimal', 'text', 'boolean']

export type RecordFormulaCheck =
  | { ok: true; quantity: FieldQuantityDefinition | null }
  | { ok: false; message: string }

/**
 * Whether a formula can be saved on a field: it reads fields that exist, are
 * not themselves calculated, hold a number, text or yes/no, and its units add
 * up. The unit of the answer comes from the fields it reads.
 */
export function checkRecordFormula(input: {
  formula: string
  fieldName: string
  resultType: string
  fields: readonly RecordFormulaField[]
}): RecordFormulaCheck {
  const formula = input.formula.trim()

  if (!formula.startsWith('=') || formula.length < 2)
    return { ok: false, message: 'A formula starts with =, such as =[a]*2.' }

  if (formula.length > RECORD_FORMULA_MAX_LENGTH)
    return {
      ok: false,
      message: `A formula can have at most ${RECORD_FORMULA_MAX_LENGTH} characters.`,
    }

  if (!RECORD_FORMULA_RESULT_TYPES.some((type) => type === input.resultType))
    return {
      ok: false,
      message: 'A calculated field is a number or text.',
    }

  const names = recordFormulaReferences(formula)

  if (names.length === 0)
    return {
      ok: false,
      message: 'Read at least one field of the record, such as [mass_g].',
    }

  const byName = new Map(input.fields.map((field) => [field.name, field]))

  for (const name of names) {
    const field = byName.get(name)

    if (name === input.fieldName)
      return { ok: false, message: 'A formula cannot read its own field.' }

    if (!field)
      return { ok: false, message: `There is no field called [${name}].` }

    if (isRecordFormulaField(field))
      return {
        ok: false,
        message: `${field.label} is calculated too. A formula reads fields that people fill in.`,
      }

    if (
      !READABLE_TYPES.includes(field.logicalType) ||
      field.cardinality !== 'one'
    )
      return {
        ok: false,
        message: `${field.label} cannot be used in a formula. A formula reads numbers, text and yes/no fields.`,
      }
  }

  const source = toSheetSource(formula, names)

  try {
    const quantity = inferCalculationQuantity({
      source,
      columns: names.map((name) => ({
        id: byName.get(name)?.id ?? name,
        origin: 'bound' as const,
        field: { quantity: byName.get(name)?.quantity ?? null },
      })),
    })

    // A dry run on stand-in values finds a formula the engine cannot read.
    const probe = evaluateOne({
      field: {
        id: 'probe',
        name: input.fieldName,
        label: input.fieldName,
        logicalType: input.resultType,
        nullable: true,
        quantity,
        unit: null,
        validation: { formula },
        cardinality: 'one',
      },
      formula,
      byName,
      names,
      values: Object.fromEntries(
        names.map((name) => {
          const type = byName.get(name)?.logicalType

          return [name, type === 'text' ? 'a' : type === 'boolean' ? true : 1]
        }),
      ),
    })

    if (
      probe.status === 'error' &&
      probe.code !== 'DIV_BY_ZERO' &&
      probe.code !== 'TYPE_RESULT'
    )
      return { ok: false, message: probe.message }

    return { ok: true, quantity }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? error.message : 'That formula cannot be read.',
    }
  }
}

type OneResult =
  | { status: 'value'; value: string | number }
  | { status: 'blank'; message: string }
  | { status: 'error'; message: string; code: string }

function evaluateOne(input: {
  field: RecordFormulaField
  formula: string
  byName: ReadonlyMap<string, RecordFormulaField>
  names: readonly string[]
  values: Record<string, z.core.util.JSONType>
}): OneResult {
  const source = toSheetSource(input.formula, input.names)

  const quantity = inferCalculationQuantity({
    source,
    columns: input.names.map((name) => ({
      id: input.byName.get(name)?.id ?? name,
      origin: 'bound' as const,
      field: { quantity: input.byName.get(name)?.quantity ?? null },
    })),
  })

  const outputField: FieldDefinition = {
    ...definitionOf(input.field),
    quantity,
  }

  const missing: string[] = []

  const inputs: SheetCalculationInput[] = input.names.map((name) => {
    const field = input.byName.get(name)
    const value = input.values[name]
    const absent = value === null || value === ''

    if (absent) missing.push(field?.label ?? name)

    return {
      dependency: { kind: 'column', id: field?.id ?? name },
      field: definitionOf(
        field ?? {
          id: name,
          name,
          label: name,
          logicalType: 'text',
          nullable: true,
          quantity: null,
          unit: null,
          validation: {},
          cardinality: 'one',
        },
      ),
      state: absent ? 'missing' : 'present',
      value: absent ? undefined : value,
      provenance: null,
    }
  })

  if (missing.length > 0)
    return {
      status: 'blank',
      message: `Waiting for ${missing.join(', ')}.`,
    }

  const result = evaluateSheetCalculation({
    calculationId: input.field.id,
    expression: source,
    outputField,
    inputs,
  })

  if (result.status === 'error') {
    return {
      status: 'error',
      code: result.errorCode,
      message:
        result.errorCode === 'DIV_BY_ZERO'
          ? 'The formula divides by zero.'
          : result.diagnostic,
    }
  }

  const value = result.value

  if (z.boolean().safeParse(value).success)
    return {
      status: 'error',
      code: 'TYPE_RESULT',
      message: 'The formula gives yes or no, not a number or text.',
    }

  if (input.field.logicalType === 'text')
    return { status: 'value', value: String(value) }

  const number = z.number().finite().safeParse(value)

  if (!number.success)
    return {
      status: 'error',
      code: 'TYPE_RESULT',
      message: 'The formula does not give a number for these values.',
    }

  if (input.field.logicalType === 'integer' && !Number.isInteger(number.data))
    return {
      status: 'error',
      code: 'TYPE_RESULT',
      message: `The answer is ${number.data}, not a whole number. Make this a number with decimals, or round it in the formula.`,
    }

  return { status: 'value', value: number.data }
}

/**
 * Works out every calculated field of a record from its other fields. A field
 * whose inputs are not all filled in stays empty and says what it waits for;
 * a formula that cannot give an answer stays empty and says why.
 */
export function evaluateRecordFormulas(
  snapshot: RecordFormulaSnapshot,
): RecordFormulaComputation {
  const byName = new Map(snapshot.fields.map((field) => [field.name, field]))
  const values: RecordFormulaComputation['values'] = {}
  const results: RecordFormulaComputation['results'] = {}

  for (const field of snapshot.fields) {
    const formula = recordFormulaOf(field)

    if (formula === null) continue

    const names = recordFormulaReferences(formula)

    const readsCalculated = names.find((name) => {
      const read = byName.get(name)

      return read === undefined || isRecordFormulaField(read)
    })

    const outcome: OneResult =
      readsCalculated !== undefined
        ? {
            status: 'error',
            code: 'REFERENCE',
            message: `The formula reads [${readsCalculated}], which is not a field people fill in.`,
          }
        : evaluateOne({
            field,
            formula,
            byName,
            names,
            values: snapshot.customFields,
          })

    if (outcome.status === 'value') {
      values[field.name] = outcome.value
      results[field.name] = { status: 'value' }
    } else {
      values[field.name] = null
      results[field.name] = { status: outcome.status, message: outcome.message }
    }
  }

  return { values, results }
}
