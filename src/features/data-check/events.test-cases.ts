export const DATA_CHECK_EVENT_CASES = [
  ['data_check.fixed', 'data_check_fix', 'create'],
  ['data_check.fix_undone', 'data_check_fix', 'update'],
  ['data_check.dismissed', 'data_check_dismissal', 'create'],
  ['data_check.restored', 'data_check_dismissal', 'delete'],
].map(([name, entityType, operation]) => ({
  name,
  entityType,
  operation,
  payload: {},
}))
