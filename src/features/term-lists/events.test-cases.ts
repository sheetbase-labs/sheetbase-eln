export const TERM_LIST_EVENT_CASES = [
  ['term_list.created', 'term_list', 'create'],
  ['term_list.updated', 'term_list', 'update'],
  ['term.added', 'term_list_term', 'create'],
  ['term.updated', 'term_list_term', 'update'],
].map(([name, entityType, operation]) => ({
  name,
  entityType,
  operation,
  payload: {},
}))
