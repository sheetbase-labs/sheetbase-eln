import { z } from 'zod'

import { flagKey, isValueFlagged } from './dataset-flags'
import type { DatasetValueFlag } from './dataset-flags'
import type { FormulaNode } from './formula-ir'
import {
  buildPersistedFormulaArtifact,
  emitFormula,
  parseFormula,
} from './formula-ir'
import type { FieldDefinition } from './field-definition'
import {
  sheetDefinitionUuidSchema as uuid,
  sheetFieldDefinitionSchema,
} from './sheet-definition'

export const sheetInstanceCalculationDependencySchema = z.discriminatedUnion(
  'kind',
  [
    z.strictObject({ kind: z.literal('column'), id: uuid }),
    z.strictObject({ kind: z.literal('local-field'), id: uuid }),
    z.strictObject({ kind: z.literal('calculation'), id: uuid }),
  ],
)

export const sheetCalculationDependencySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('column'), id: uuid }),
  z.strictObject({ kind: z.literal('local-field'), id: uuid }),
  z.strictObject({ kind: z.literal('calculation'), id: uuid }),
  z.strictObject({ kind: z.literal('parameter'), id: uuid }),
])

export const CALCULATION_OUTPUT_TYPES = [
  'integer',
  'decimal',
  'text',
  'boolean',
] as const

export const sheetInstanceCalculationSchema = z
  .strictObject({
    id: uuid,
    key: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/),
    label: z.string().trim().min(1).max(200),
    lifecycle: z.enum(['active', 'retired']),
    outputField: sheetFieldDefinitionSchema,
    dependencies: z.array(sheetInstanceCalculationDependencySchema).max(64),
    expression: z.strictObject({
      language: z.literal('sheetbase-formula-v1'),
      source: z.string().trim().min(1).max(8_192),
    }),
  })
  .superRefine((calculation, context) => {
    if (
      calculation.outputField.fieldId !== calculation.id ||
      calculation.outputField.computation.mode !== 'computed' ||
      calculation.outputField.computation.expressionId !== calculation.id ||
      calculation.outputField.cardinality !== 'one' ||
      !CALCULATION_OUTPUT_TYPES.some(
        (type) => type === calculation.outputField.logicalType,
      )
    )
      context.addIssue({
        code: 'custom',
        path: ['outputField'],
        message:
          'Calculation output must be a scalar number, text or boolean computed FieldDefinition with matching identity.',
      })

    const dependencyIds = calculation.dependencies.map(
      (dependency) => dependency.id,
    )

    if (
      new Set(dependencyIds).size !== dependencyIds.length ||
      dependencyIds.includes(calculation.id)
    )
      context.addIssue({
        code: 'custom',
        path: ['dependencies'],
        message:
          'Calculation dependencies must be unique and cannot be self-referential.',
      })
  })

export type SheetCalculationDependency = z.infer<
  typeof sheetCalculationDependencySchema
>

export type SheetInstanceCalculationDependency = z.infer<
  typeof sheetInstanceCalculationDependencySchema
>

export type SheetInstanceCalculation = z.infer<
  typeof sheetInstanceCalculationSchema
>

export type SheetCalculationColumnOrigin = 'bound' | 'local' | 'calculation'

const DEPENDENCY_MAP_TABLE_ID = '00000000-0000-4000-8000-0000000000f2'

function dummyRowIds(count: number): string[] {
  const size = Math.min(Math.max(count, 1), 256)

  return Array.from({ length: size }, (_, index) => {
    const n = String(index + 1).padStart(12, '0')

    return `00000000-0000-4000-8000-${n}`
  })
}

function dependencyKind(
  origin: SheetCalculationColumnOrigin,
): SheetInstanceCalculationDependency['kind'] {
  if (origin === 'bound') return 'column'

  if (origin === 'calculation') return 'calculation'

  return 'local-field'
}

export function sheetCalculationDependenciesFromExpression(input: {
  source: string
  columns: ReadonlyArray<{
    id: string
    origin: SheetCalculationColumnOrigin
  }>
  rowCount?: number
}): SheetInstanceCalculationDependency[] {
  const source = input.source.trim()

  if (!source.startsWith('=')) throw new Error('A formula must begin with =.')

  const parsed = parseFormula(source, {
    tableId: DEPENDENCY_MAP_TABLE_ID,
    rowIds: dummyRowIds(input.rowCount ?? 32),
    columnIds: input.columns.map((column) => column.id),
  })

  const artifact = buildPersistedFormulaArtifact(
    parsed,
    DEPENDENCY_MAP_TABLE_ID,
  )

  const originById = new Map(
    input.columns.map((column) => [column.id, column.origin]),
  )

  const seen = new Set<string>()
  const dependencies: SheetInstanceCalculationDependency[] = []

  for (const cell of artifact.dependencies) {
    if (seen.has(cell.columnId)) continue
    seen.add(cell.columnId)
    const origin = originById.get(cell.columnId)

    if (!origin)
      throw new Error(
        'A formula referenced a column that is not on this Sheet.',
      )
    dependencies.push({ kind: dependencyKind(origin), id: cell.columnId })
  }

  return dependencies
}

export function buildSheetCalculationExpression(input: {
  source: string
  columns: ReadonlyArray<{
    id: string
    origin: SheetCalculationColumnOrigin
  }>
}) {
  const dependencies = sheetCalculationDependenciesFromExpression({
    ...input,
    rowCount: 1,
  })

  const maps = {
    tableId: DEPENDENCY_MAP_TABLE_ID,
    rowIds: dummyRowIds(1),
    columnIds: input.columns.map((column) => column.id),
  }

  const artifact = buildPersistedFormulaArtifact(
    parseFormula(input.source.trim(), maps),
    DEPENDENCY_MAP_TABLE_ID,
  )

  return {
    dependencies,
    source: emitFormula(artifact, {
      ...maps,
      columnIds: dependencies.map((dependency) => dependency.id),
    }),
  }
}

/**
 * The unit a formula's answer carries, worked out from the columns it reads:
 * `=A1*2` of a column in IU/mL is in IU/mL, a ratio of two columns in the same
 * unit has none. Null when the formula carries no unit or cannot be read.
 */
export function inferCalculationQuantity(input: {
  source: string
  columns: ReadonlyArray<{
    id: string
    origin: SheetCalculationColumnOrigin
    field?: { quantity: FieldDefinition['quantity'] } | null
  }>
}): FieldDefinition['quantity'] {
  try {
    const parsed = parseFormula(input.source.trim(), {
      tableId: DEPENDENCY_MAP_TABLE_ID,
      rowIds: dummyRowIds(1),
      columnIds: input.columns.map((column) => column.id),
    })

    if (parsed.status !== 'supported') return null
    const byId = new Map(input.columns.map((column) => [column.id, column]))

    const key = expressionQuantity(
      parsed.artifact.template,
      parsed.artifact.bindings.flatMap((binding) => {
        const quantity =
          binding.kind === 'cell'
            ? byId.get(binding.cell.columnId)?.field?.quantity
            : null

        return [quantity ? JSON.stringify(quantity) : null]
      }),
    )

    return key === null ? null : JSON.parse(key)
  } catch {
    return null
  }
}

export type SheetCalculationInput = {
  dependency: SheetCalculationDependency
  field: FieldDefinition
  state: 'present' | 'missing' | 'unmatched' | 'excluded'
  value?: unknown
  provenance: unknown
}

const DATASET_PROVENANCE = z.object({
  sourceKind: z.literal('dataset'),
  sourceRowId: z.string(),
  sourceFieldId: z.string(),
})

export const INPUT_LOGICAL_TYPES = [
  'integer',
  'decimal',
  'text',
  'boolean',
] as const

const NUMBER_OR_NAN = z.union([z.number(), z.nan()])

export type SheetCalculationValue = number | string | boolean

export function inputValueSchema(
  logicalType: (typeof INPUT_LOGICAL_TYPES)[number],
) {
  switch (logicalType) {
    case 'text':
      return z.string()
    case 'boolean':
      return z.boolean()
    case 'integer':
    case 'decimal':
      return z.number().finite()
  }
}

export function outputValueSchema(
  logicalType: (typeof CALCULATION_OUTPUT_TYPES)[number],
) {
  switch (logicalType) {
    case 'text':
      return z.string()
    case 'boolean':
      return z.boolean()
    case 'integer':
    case 'decimal':
      return NUMBER_OR_NAN
  }
}

export function inputLogicalType(field: FieldDefinition) {
  return INPUT_LOGICAL_TYPES.find((type) => type === field.logicalType)
}

export function flaggedValueForProvenance<Value>(
  provenance: Value,
  flagIndex: ReadonlyMap<string, DatasetValueFlag>,
): DatasetValueFlag | undefined {
  const candidate = DATASET_PROVENANCE.safeParse(provenance)

  if (!candidate.success) return undefined

  const { sourceRowId, sourceFieldId } = candidate.data

  if (!isValueFlagged(flagIndex, sourceRowId, sourceFieldId)) return undefined

  return flagIndex.get(flagKey(sourceRowId, sourceFieldId))
}

export type SheetCalculationResult =
  | {
      status: 'value'
      value: SheetCalculationValue
      dependencyProvenance: unknown[]
    }
  | {
      status: 'error'
      errorCode:
        | 'MISSING'
        | 'UNMATCHED'
        | 'EXCLUDED'
        | 'TYPE'
        | 'QUANTITY'
        | 'DIV_BY_ZERO'
        | 'EVALUATION'
      diagnostic: string
      dependencyProvenance: unknown[]
    }

export const quantityKey = (field: FieldDefinition) =>
  field.quantity === null ? null : JSON.stringify(field.quantity)

const COMPARISON_OPERATORS = new Set(['=', '<>', '<', '<=', '>', '>='])

const LOGIC_FUNCTIONS = new Set(['AND', 'OR', 'NOT', 'XOR'])

const QUANTITY_RULES = {
  addition: 'Addition and subtraction require exact quantity metadata.',
  multiplication:
    'Multiplication of two quantities is outside the safe profile.',
  division: 'Division requires an exact quantity match or a scalar divisor.',
  exponent: 'Quantity exponentiation is outside the safe profile.',
  comparison:
    'A comparison needs like quantity metadata on both sides, or a plain number on one side.',
  logic: 'Logical functions take plain values, not quantities.',
  branches: 'The two answers of IF must carry the same quantity metadata.',
  unsupported: 'Only deterministic scalar arithmetic is supported.',
} as const

export function expressionQuantity(
  node: FormulaNode,
  quantities: Array<string | null>,
): string | null {
  switch (node.kind) {
    case 'number':
    case 'string':
    case 'boolean':
      return null
    case 'reference':
      return quantities[node.slot] ?? null
    case 'unary':
    case 'percent':
      return expressionQuantity(node.operand, quantities)
    case 'binary': {
      const left = expressionQuantity(node.left, quantities)
      const right = expressionQuantity(node.right, quantities)

      if (node.operator === '+' || node.operator === '-') {
        if (left !== right) throw new Error(QUANTITY_RULES.addition)

        return left
      }

      if (node.operator === '*') {
        if (left !== null && right !== null)
          throw new Error(QUANTITY_RULES.multiplication)

        return left ?? right
      }

      if (node.operator === '/') {
        if (right === null) return left

        if (left === right) return null
        throw new Error(QUANTITY_RULES.division)
      }

      if (node.operator === '^') {
        if (right !== null || left !== null)
          throw new Error(QUANTITY_RULES.exponent)

        return null
      }

      if (COMPARISON_OPERATORS.has(node.operator)) {
        if (left !== null && right !== null && left !== right)
          throw new Error(QUANTITY_RULES.comparison)

        return null
      }

      throw new Error(QUANTITY_RULES.unsupported)
    }

    case 'call': {
      const quantities_ = node.arguments.map((argument) =>
        expressionQuantity(argument, quantities),
      )

      if (LOGIC_FUNCTIONS.has(node.functionId)) {
        if (quantities_.some((quantity) => quantity !== null))
          throw new Error(QUANTITY_RULES.logic)

        return null
      }

      if (node.functionId === 'IF') {
        const [condition, whenTrue, whenFalse] = quantities_

        if (node.arguments.length < 2 || node.arguments.length > 3)
          throw new Error(QUANTITY_RULES.unsupported)

        if (condition !== null) throw new Error(QUANTITY_RULES.logic)

        const otherwise = node.arguments.length === 3 ? whenFalse : null

        if (whenTrue !== otherwise) throw new Error(QUANTITY_RULES.branches)

        return whenTrue
      }

      throw new Error(QUANTITY_RULES.unsupported)
    }
  }
}
