import { defineAssistant } from '../define'
import { isPipelineConnectionAction } from './cards'
import type {
  PipelineConnectionAction,
  PipelineConnectionProposeToolName,
} from './cards'

const words = (key: string) => `features.pipelineConnections.cards.${key}`

export const assistant = defineAssistant<
  PipelineConnectionAction,
  PipelineConnectionProposeToolName
>()({
  isAction: isPipelineConnectionAction,
  async run(client, action) {
    const { runPipelineConnectionAction } = await import('./cards-run')

    return runPipelineConnectionAction(client, action)
  },
  cardWords: {
    'pipeline_connection.add': words('addConnection'),
    'pipeline_connection.change': words('changeConnection'),
    'pipeline_connection.remove': words('removeConnection'),
  },
})
