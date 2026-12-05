import type { z } from 'zod'

import type { ProviderToolDef } from '#/lib/ai-providers/types'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'

export type ToolArguments = Record<string, z.core.util.JSONType>

export type FeatureProposalOutcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

export interface FeatureAssistantServer {
  readDefs?: () => ProviderToolDef[]
  isReadTool?: (name: string) => boolean
  runReadTool?: (
    name: string,

    args: ToolArguments,
    context: LabToolContext,
  ) => Promise<{ text: string; isError: boolean }>
  proposalDefs?: () => ProviderToolDef[]
  isProposalTool?: (name: string) => boolean
  buildProposal?: (
    name: string,

    args: ToolArguments,
    context: LabToolContext,
  ) => Promise<FeatureProposalOutcome>
}

export function defineAssistantServer(
  server: FeatureAssistantServer,
): FeatureAssistantServer {
  return Object.freeze(server)
}
