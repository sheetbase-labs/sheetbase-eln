import { defineAssistant } from '../define'
import { isBackgroundTaskAction } from './cards'
import type {
  BackgroundTaskAction,
  BackgroundTaskProposeToolName,
} from './cards'

export const assistant = defineAssistant<
  BackgroundTaskAction,
  BackgroundTaskProposeToolName
>()({
  isAction: isBackgroundTaskAction,
  async run(client, action) {
    const { runBackgroundTaskAction } = await import('./cards-run')

    return runBackgroundTaskAction(client, action)
  },
  cardWords: {
    'background_task.start': 'features.backgroundTasks.cards.start',
    'background_task.stop': 'features.backgroundTasks.cards.stop',
    'background_task.undo': 'features.backgroundTasks.cards.undo',
    'background_task.retry': 'features.backgroundTasks.cards.retry',
  },
})
