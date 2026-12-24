import { defineFeature } from '../define'
import {
  LAB_MOVE_GET_TOOL,
  LAB_MOVE_OPERATIONS,
  LAB_MOVE_START_TOOL,
  LAB_MOVE_STOP_TOOL,
  LAB_MOVE_UNDO_TOOL,
} from './operations'

export const feature = defineFeature({
  name: 'move-in',
  operations: LAB_MOVE_OPERATIONS,
  eventLabels: {
    'lab_move.started': 'A lab move starts',
    'lab_move.progress': 'A lab move saves more items',
    'lab_move.finished': 'A lab move finishes',
    'lab_move.undone': 'A lab move is undone',
  },
  agentArea: { area: 'Moving a lab in', match: /lab_move/ },
  assistantReadTools: [LAB_MOVE_GET_TOOL],
  assistantCardActions: {
    [LAB_MOVE_START_TOOL]: 'start the lab move',
    [LAB_MOVE_STOP_TOOL]: 'stop the lab move',
    [LAB_MOVE_UNDO_TOOL]: 'undo the lab move',
  },
})
