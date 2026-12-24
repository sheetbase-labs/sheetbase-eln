export const PLUGIN_TRUST_EVENT_FIXTURES: ReadonlyArray<{
  name: string
  entityType: string
  operation: string
  payload: { change: string }
}> = [
  {
    name: 'extension.trusted_key.added',
    entityType: 'extension',
    operation: 'update',
    payload: { change: 'trusted_key_added' },
  },
  {
    name: 'extension.trusted_key.removed',
    entityType: 'extension',
    operation: 'update',
    payload: { change: 'trusted_key_removed' },
  },
]
