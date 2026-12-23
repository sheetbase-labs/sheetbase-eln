export const PLUGIN_STORE_EVENT_CASES = [
  ['plugin_store.set', 'plugin_store', 'update'],
  ['plugin_store.deleted', 'plugin_store', 'delete'],
].map(([name, entityType, operation]) => ({
  name,
  entityType,
  operation,
  payload: {},
}))
