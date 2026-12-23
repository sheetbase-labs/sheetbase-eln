export const PLUGIN_SETUP_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: { change: string }
}> = [
  {
    name: 'extension.setup.applied',
    entityType: 'extension',
    operation: 'update',
    payload: { change: 'setup_applied' },
  },
]
