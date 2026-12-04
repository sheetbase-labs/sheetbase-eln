import { defineAssistant } from '../define'
import { isUndoAction } from './undo'
import type { ChangesProposeToolName, UndoAction } from './undo'

export const assistant = defineAssistant<UndoAction, ChangesProposeToolName>()({
  isAction: isUndoAction,
  async run(client, action) {
    const { runUndoAction } = await import('./cards-run')

    return runUndoAction(client, action)
  },
  cardWords: {
    'changes.undo': 'features.aiUndo.cards.undoChanges',
  },
})
