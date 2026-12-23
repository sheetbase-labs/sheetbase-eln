export const SETUP_FILE_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: { effect: string }
}> = [
  {
    name: 'lab_setup.imported',
    entityType: 'lab_setup',
    operation: 'create',
    payload: { effect: 'imported' },
  },
]
