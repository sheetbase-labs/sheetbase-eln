import { z } from 'zod'

import { parseCensored } from './censored-value'
import type { FieldDefinition } from './field-definition'
import { numberForChecks } from './entered-number'
import { parseFormula } from './formula-ir'
import {
  CALCULATION_OUTPUT_TYPES,
  expressionQuantity,
  INPUT_LOGICAL_TYPES,
  inputLogicalType,
  inputValueSchema,
  outputValueSchema,
  quantityKey,
} from './sheet-calculation'
import type {
  SheetCalculationInput,
  SheetCalculationResult,
} from './sheet-calculation'
import { buildScientificWorkbook } from './scientific-workbook'

export function evaluateSheetCalculation(request: {
  calculationId: string
  expression: string
  outputField: FieldDefinition
  inputs: SheetCalculationInput[]
}): SheetCalculationResult {
  // A number column may hold a number as it was typed ('1.0'); the
  // calculation reads the number.
  const input = {
    ...request,
    inputs: request.inputs.map((item) => ({
      ...item,
      value: numberForChecks(item.field.logicalType, item.value),
    })),
  }

  const dependencyProvenance = input.inputs.map((item) => item.provenance)
  const excluded = input.inputs.find((item) => item.state === 'excluded')

  if (excluded)
    return {
      status: 'error',
      errorCode: 'EXCLUDED',
      diagnostic: 'A flagged value is excluded from this calculation.',
      dependencyProvenance,
    }
  const absent = input.inputs.find((item) => item.state !== 'present')

  if (absent)
    return {
      status: 'error',
      errorCode: absent.state === 'unmatched' ? 'UNMATCHED' : 'MISSING',
      diagnostic:
        absent.state === 'unmatched'
          ? 'A governed dependency source was unmatched.'
          : 'A calculation dependency is missing.',
      dependencyProvenance,
    }

  const limited = input.inputs.find(({ value }) =>
    parseCensored(z.string().safeParse(value).data),
  )

  if (limited)
    return {
      status: 'error',
      errorCode: 'TYPE',
      diagnostic: `${String(limited.value)} is a result at a limit, not a number. Enter the number to calculate with, or leave this row out.`,
      dependencyProvenance,
    }

  if (
    input.inputs.some(({ field, value }) => {
      const type = inputLogicalType(field)

      return (
        type === undefined ||
        field.cardinality !== 'one' ||
        !inputValueSchema(type).safeParse(value).success
      )
    })
  )
    return {
      status: 'error',
      errorCode: 'TYPE',
      diagnostic:
        'The safe calculation profile accepts scalar number, text and boolean inputs only.',
      dependencyProvenance,
    }

  const outputType = CALCULATION_OUTPUT_TYPES.find(
    (type) => type === input.outputField.logicalType,
  )

  if (outputType === undefined)
    return {
      status: 'error',
      errorCode: 'TYPE',
      diagnostic:
        'The safe calculation profile produces a number, text or a boolean.',
      dependencyProvenance,
    }

  const rowId = '00000000-0000-4000-8000-000000000001'
  const tableId = '00000000-0000-4000-8000-000000000002'
  const outputColumnId = input.calculationId

  const columns = [
    ...input.inputs.map((item, index) => ({
      id: item.dependency.id,
      createdAt: new Date(index).toISOString(),
      logicalType: z.enum(INPUT_LOGICAL_TYPES).parse(item.field.logicalType),
    })),
    {
      id: outputColumnId,
      createdAt: new Date(input.inputs.length).toISOString(),
      logicalType: outputType,
    },
  ]

  let parsed: ReturnType<typeof parseFormula>

  try {
    parsed = parseFormula(input.expression, {
      tableId,
      rowIds: [rowId],
      columnIds: columns.map(({ id }) => id),
    })

    if (parsed.status !== 'supported') throw new Error('Unsupported function.')

    const actualDependencies = parsed.artifact.bindings.map((binding) =>
      binding.kind === 'cell' ? binding.cell.columnId : null,
    )

    const declaredIds = input.inputs.map(({ dependency }) => dependency.id)
    const declaredIdSet = new Set(declaredIds)
    const actualDependencySet = new Set(actualDependencies)

    if (
      actualDependencies.some((id) => id === null || !declaredIdSet.has(id)) ||
      declaredIds.some((id) => !actualDependencySet.has(id))
    )
      throw new Error(
        'A1 references must exactly match the semantic dependencies.',
      )

    const fieldByDependency = new Map(
      input.inputs.map(({ dependency, field }) => [dependency.id, field]),
    )

    const inferred = expressionQuantity(
      parsed.artifact.template,
      actualDependencies.flatMap((id) => {
        const field = id === null ? undefined : fieldByDependency.get(id)

        return field === undefined ? [] : [quantityKey(field)]
      }),
    )

    if (inferred !== quantityKey(input.outputField))
      throw new Error(
        'Output quantity metadata does not exactly match the expression.',
      )
  } catch (error) {
    return {
      status: 'error',
      errorCode:
        error instanceof Error &&
        error.message.toLowerCase().includes('quantity')
          ? 'QUANTITY'
          : 'EVALUATION',
      diagnostic:
        error instanceof Error
          ? error.message
          : 'Invalid calculation expression.',
      dependencyProvenance,
    }
  }

  const workbook = buildScientificWorkbook([
    {
      id: tableId,
      columns,
      rows: [
        {
          id: rowId,
          createdAt: new Date(0).toISOString(),
          cells: Object.fromEntries([
            ...input.inputs.map((item) => [
              item.dependency.id,
              { literal: item.value },
            ]),
            [outputColumnId, {}],
          ]),
        },
      ],
    },
  ])

  try {
    workbook.setFormula(
      { tableId, rowId, columnId: outputColumnId },
      input.expression,
    )
    const result = workbook.get({ tableId, rowId, columnId: outputColumnId })

    if (result.status === 'error')
      return {
        status: 'error',
        errorCode:
          result.error === 'DIV_BY_ZERO' ? 'DIV_BY_ZERO' : 'EVALUATION',
        diagnostic: `Formula evaluated to ${result.error}.`,
        dependencyProvenance,
      }

    const output = result.logical.ok
      ? outputValueSchema(outputType).safeParse(result.logical.value)
      : undefined

    if (!output?.success)
      return {
        status: 'error',
        errorCode: 'TYPE',
        diagnostic: 'Formula result did not match the declared output type.',
        dependencyProvenance,
      }

    return {
      status: 'value',
      value: output.data,
      dependencyProvenance,
    }
  } finally {
    workbook.destroy()
  }
}
