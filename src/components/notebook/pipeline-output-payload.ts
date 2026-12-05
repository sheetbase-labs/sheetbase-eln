import { z } from 'zod'

export const pipelineOutputPayload = z.looseObject({
  runId: z.string().optional().catch(undefined),
  datasetId: z.string().optional().catch(undefined),
  datasetVersionId: z.string().optional().catch(undefined),
  label: z.string().optional().catch(undefined),
  proposalId: z.string().optional().catch(undefined),
})
