import type { CurveDefinition } from './analysis-definition'
import type { ChartSpec } from './chart-spec'
import type { CurveModel } from './curve-fit'

/** The curve fit that reads the same x and y a chart plots, one per series. */
export function curveFitDefinition(
  spec: ChartSpec,
  model: CurveModel,
): CurveDefinition | null {
  const { x, y, series } = spec.fields

  if (!x || !y.fieldId) return null

  return {
    definitionVersion: 1,
    kind: 'curve',
    datasets: spec.datasets,
    dose: { fieldId: x.fieldId },
    response: { fieldId: y.fieldId },
    model,
    label: null,
    group: series ? { fieldId: series.fieldId } : null,
  }
}
