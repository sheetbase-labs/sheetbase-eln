export const MOVE_IN_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: { effect: string }
}> = [
  {
    name: 'lab_move.started',
    entityType: 'lab_move',
    operation: 'update',
    payload: { effect: 'started' },
  },
  {
    name: 'lab_move.progress',
    entityType: 'lab_move',
    operation: 'update',
    payload: { effect: 'progress' },
  },
  {
    name: 'lab_move.finished',
    entityType: 'lab_move',
    operation: 'update',
    payload: { effect: 'finished' },
  },
  {
    name: 'lab_move.undone',
    entityType: 'lab_move',
    operation: 'update',
    payload: { effect: 'undone' },
  },
]
