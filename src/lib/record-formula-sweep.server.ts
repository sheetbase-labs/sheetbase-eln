import { createBackgroundSweep } from './background-sweep.server'
import { sweepRecordFormulas } from './record-formula.server'

export const RECORD_FORMULA_SWEEP_INTERVAL_MS = 30_000

const sweep = createBackgroundSweep('record-formulas')

/**
 * Every half minute: records changed by the API, an import or a pipeline get
 * their calculated fields worked out again. Edits made in the app are worked
 * out straight away.
 */
export function startRecordFormulaSweep(): void {
  sweep.start(async () => {
    await sweepRecordFormulas()
  }, RECORD_FORMULA_SWEEP_INTERVAL_MS)
}
