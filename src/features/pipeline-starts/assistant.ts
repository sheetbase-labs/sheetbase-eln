import { defineAssistant } from '../define'
import { isPipelineStartsAction } from './cards'
import type {
  PipelineStartsAction,
  PipelineStartsProposeToolName,
} from './cards'

export const assistant = defineAssistant<
  PipelineStartsAction,
  PipelineStartsProposeToolName
>()({
  isAction: isPipelineStartsAction,
  async run(client, action) {
    const { runPipelineStartsAction } = await import('./cards-run')

    return runPipelineStartsAction(client, action)
  },
  cardWords: {
    'pipeline.start_rules': 'features.pipelineStarts.cards.setStartRules',
  },
})
