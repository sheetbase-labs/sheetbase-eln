import { defineAssistant } from '../define'
import { isVocabularyAction } from './cards'
import type { VocabularyAction, VocabularyProposeToolName } from './cards'

const words = (key: string) => `features.vocabulary.cards.${key}`

export const assistant = defineAssistant<
  VocabularyAction,
  VocabularyProposeToolName
>()({
  isAction: isVocabularyAction,
  async run(client, action) {
    const { runVocabularyAction } = await import('./cards-run')

    return runVocabularyAction(client, action)
  },
  cardWords: {
    'unit.create': words('createUnit'),
    'unit.update': words('updateUnit'),
    'unit.delete': words('deleteUnit'),
    'storage_unit_type.create': words('createType'),
    'storage_unit_type.rename': words('renameType'),
    'storage_unit_type.delete': words('deleteType'),
  },
})
