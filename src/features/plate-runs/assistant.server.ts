import {
  buildPlateExperimentProposal,
  isPlateExperimentProposalTool,
  plateExperimentProposalDefs,
} from '#/lib/plate-experiment.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  proposalDefs: plateExperimentProposalDefs,
  isProposalTool: isPlateExperimentProposalTool,
  buildProposal: (name, args, context) =>
    buildPlateExperimentProposal(name, args, context),
})
