import { defineAssistant } from '../define'
import { isSourceRemovalAction } from './cards'
import type { SourceRemovalAction, SourceRemovalProposeToolName } from './cards'

const words = (key: string) => `features.sourceRemoval.cards.${key}`

export const assistant = defineAssistant<
  SourceRemovalAction,
  SourceRemovalProposeToolName
>()({
  isAction: isSourceRemovalAction,
  async run(client, action) {
    const { runSourceRemovalAction } = await import('./cards-run')

    return runSourceRemovalAction(client, action)
  },
  cardWords: {
    'source_removal.retire_parser_version': words('retireParserVersion'),
    'source_removal.delete_parser': words('deleteParser'),
    'source_removal.delete_connector': words('deleteConnector'),
  },
})
