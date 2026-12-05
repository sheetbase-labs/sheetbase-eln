import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { createDataClient } from './data-client'
import { readSignaturePolicy } from './signature-certification'
import type { SignaturePolicy } from './signature-certification'
import { adminQueryKeys, fetchWorkspaceSettings } from './workspace-admin'

const dataClient = createDataClient()

const DEFAULT_REVIEW_WORKFLOW = 'default-scientific-review'
const DEFAULT_MIN_REVIEWERS = 1

export interface ReviewWorkflow {
  enabled: boolean
  workflow: string
  minReviewers: number
}

export interface SignaturePolicySettings {
  policy: SignaturePolicy
  reviewWorkflow: ReviewWorkflow
}

const reviewWorkflowConfigSchema = z.object({
  workflow: z.string().catch(DEFAULT_REVIEW_WORKFLOW),
  minReviewers: z.coerce.number().int().min(1).catch(DEFAULT_MIN_REVIEWERS),
})

export function useSignaturePolicy(
  workspaceId: string | undefined,
): SignaturePolicySettings {
  const settings = useQuery({
    queryKey: adminQueryKeys.settings(workspaceId ?? ''),
    queryFn: () => fetchWorkspaceSettings(dataClient, workspaceId ?? ''),
    enabled: Boolean(workspaceId),
  })

  return {
    policy: readSignaturePolicy(settings.data?.signaturePolicy),
    reviewWorkflow: readReviewWorkflow(settings.data),
  }
}

export function readReviewWorkflow(
  settings:
    | { reviewWorkflowEnabled: boolean; reviewWorkflowConfig: unknown }
    | null
    | undefined,
): ReviewWorkflow {
  const parsed = reviewWorkflowConfigSchema.safeParse(
    settings?.reviewWorkflowConfig,
  )

  const config = parsed.success
    ? parsed.data
    : { workflow: DEFAULT_REVIEW_WORKFLOW, minReviewers: DEFAULT_MIN_REVIEWERS }

  return {
    enabled: settings?.reviewWorkflowEnabled ?? false,
    workflow: config.workflow,
    minReviewers: config.minReviewers,
  }
}
