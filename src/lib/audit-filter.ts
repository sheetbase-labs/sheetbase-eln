import type { AuditEventsFilter } from '#/lib/audit-history'

export interface AuditSearch {
  record?: string

  from?: string

  to?: string
}

export function auditFilterFromSearch(
  search: AuditSearch,
): Pick<AuditEventsFilter, 'object' | 'from' | 'to'> {
  const filter: Pick<AuditEventsFilter, 'object' | 'from' | 'to'> = {}

  if (search.record) filter.object = search.record

  if (search.from) filter.from = `${search.from}T00:00:00.000Z`

  if (search.to) filter.to = `${search.to}T23:59:59.999Z`

  return filter
}
