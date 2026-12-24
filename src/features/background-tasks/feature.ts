import { defineFeature } from '../define'
import {
  BACKGROUND_TASK_GET_TOOL,
  BACKGROUND_TASK_OPERATIONS,
  BACKGROUND_TASK_RETRY_TOOL,
  BACKGROUND_TASK_START_TOOL,
  BACKGROUND_TASK_STOP_TOOL,
  BACKGROUND_TASK_UNDO_TOOL,
} from './operations'

export const feature = defineFeature({
  name: 'background-tasks',
  operations: BACKGROUND_TASK_OPERATIONS,
  notExposed: {
    background_tasks:
      'A person’s own queue of bulk changes, read through get_background_task and list_background_tasks so a token only ever sees what its person started.',
    background_task_items:
      'The records of a background task, read through get_background_task.',
  },
  eventLabels: {
    'background_task.started':
      'A bulk change is queued to run in the background',
    'background_task.finished': 'A background task finishes or is stopped',
  },
  agentArea: {
    area: 'Background tasks',
    match: /background_task/,
  },
  assistantReadTools: [BACKGROUND_TASK_GET_TOOL],
  assistantCardActions: {
    [BACKGROUND_TASK_START_TOOL]: 'change many records in the background',
    [BACKGROUND_TASK_STOP_TOOL]: 'stop a background task',
    [BACKGROUND_TASK_UNDO_TOOL]: 'undo a background task',
    [BACKGROUND_TASK_RETRY_TOOL]: 'try a background task’s failures again',
  },
})
