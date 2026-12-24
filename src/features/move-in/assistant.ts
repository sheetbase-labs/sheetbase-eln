import { defineAssistant } from '../define'
import { isLabMoveAction } from './cards'
import type { LabMoveAction, LabMoveProposeToolName } from './cards'

export const assistant = defineAssistant<
  LabMoveAction,
  LabMoveProposeToolName
>()({
  isAction: isLabMoveAction,
  async run(client, action) {
    const { runLabMoveAction } = await import('./cards-run')

    return runLabMoveAction(client, action)
  },
  cardWords: {
    'lab_move.start': 'features.moveIn.cards.start',
    'lab_move.stop': 'features.moveIn.cards.stop',
    'lab_move.undo': 'features.moveIn.cards.undo',
  },
})
