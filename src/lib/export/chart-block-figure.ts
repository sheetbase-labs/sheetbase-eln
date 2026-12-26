import type { z } from 'zod'

import {
  chartSpec,
  frozenChart,
} from '#/components/notebook/scientific-payload'
import {
  materialiseFrozenChart,
  materialiseFrozenFacets,
} from '#/lib/chart-data'
import { figureFromChart } from './chart-figure'
import type { PdfFigure } from './chart-figure'

/** A chart block carries its own numbers, so it needs nothing looked up. */
export function chartBlockFigure(
  title: string,
  payload: Record<string, z.infer<typeof z.json>>,
): PdfFigure | null {
  const spec = chartSpec.safeParse(payload.spec)
  const frozen = frozenChart.safeParse(payload.frozen)

  if (!spec.success || !frozen.success) return null

  return figureFromChart(
    title,
    spec.data,
    materialiseFrozenChart(frozen.data),
    materialiseFrozenFacets(frozen.data)?.panels,
  )
}
