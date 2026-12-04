export function listFailed(query: {
  isError: boolean
  data: unknown
}): boolean {
  return query.isError && query.data === undefined
}
