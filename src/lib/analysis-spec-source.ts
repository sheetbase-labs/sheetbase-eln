import { z } from 'zod'

import type { AnalysisViewWire } from '#/lib/analysis-studio-data'

const storedChartSourceSchema = z.object({
  datasets: z
    .array(z.object({ datasetId: z.string().optional() }))
    .optional()
    .nullable(),
})

export function specSourceDatasetId(
  spec: AnalysisViewWire['charts'][number],
): string | undefined {
  const parsed = storedChartSourceSchema.safeParse(spec)

  return parsed.success ? parsed.data.datasets?.[0]?.datasetId : undefined
}
