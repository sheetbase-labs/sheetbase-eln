export const BACKGROUND_TASK_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: { effect: string }
}> = [
  {
    name: 'background_task.started',
    entityType: 'background_task',
    operation: 'update',
    payload: { effect: 'started' },
  },
  {
    name: 'background_task.finished',
    entityType: 'background_task',
    operation: 'update',
    payload: { effect: 'finished' },
  },
]
