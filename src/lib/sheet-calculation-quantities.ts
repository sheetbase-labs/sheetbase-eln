import { inferCalculationQuantity } from './sheet-calculation'
import type { SheetInstance } from './sheet-instance-data'

type State = SheetInstance['state']

type Calculation = NonNullable<State['instanceCalculations']>[number]

/**
 * The edits that keep each calculated column's unit in step with the columns it
 * reads. A calculation answers in the unit its formula carries, so when a column
 * it reads is given another unit its answer has to follow, or it stops
 * calculating.
 */
export function calculationQuantityEdits(state: State): Calculation[] {
  const fields = new Map(
    state.localFields.map((field) => [field.fieldId, field.quantity]),
  )

  const calculations = state.instanceCalculations ?? []

  for (const calculation of calculations)
    fields.set(calculation.id, calculation.outputField.quantity)

  return calculations.flatMap((calculation) => {
    if (calculation.lifecycle !== 'active') return []

    const quantity = inferCalculationQuantity({
      source: calculation.expression.source,
      columns: calculation.dependencies.map((dependency) => ({
        id: dependency.id,
        origin: 'local' as const,
        field: { quantity: fields.get(dependency.id) ?? null },
      })),
    })

    return JSON.stringify(quantity) ===
      JSON.stringify(calculation.outputField.quantity)
      ? []
      : [
          {
            ...calculation,
            outputField: { ...calculation.outputField, quantity },
          },
        ]
  })
}
