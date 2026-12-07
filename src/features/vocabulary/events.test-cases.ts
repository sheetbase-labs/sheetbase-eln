export const VOCABULARY_EVENT_CASES = [
  ['unit.created', 'workspace_unit', 'create'],
  ['unit.updated', 'workspace_unit', 'update'],
  ['unit.deleted', 'workspace_unit', 'delete'],
  ['storage_unit_type.created', 'storage_unit_type', 'create'],
  ['storage_unit_type.updated', 'storage_unit_type', 'update'],
  ['storage_unit_type.deleted', 'storage_unit_type', 'delete'],
].map(([name, entityType, operation]) => ({
  name,
  entityType,
  operation,
  payload: {},
}))
