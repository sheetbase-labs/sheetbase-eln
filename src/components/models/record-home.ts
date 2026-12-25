import { useQuery } from '@tanstack/react-query'

import { recordNav } from '#/components/shell/nav'
import type { NavItem } from '#/components/shell/nav'
import type { OpenRecord } from '#/components/shell/primary-create'
import {
  fetchRecord,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { fetchRequestForms, requestKeys } from '#/lib/requests'
import { fetchIncidentModels, qualityKeys } from '#/lib/result-quality'

import { useWorkspaceRecordModel } from './models-data'

/** The sidebar page a kind of record is listed on; a lab's own model has none. */
function recordHome({
  kind,
  isRegistry = false,
  isIncident = false,
  isRequest = false,
}: {
  kind: string
  isRegistry?: boolean
  isIncident?: boolean
  isRequest?: boolean
}): NavItem | null {
  const key = isRegistry
    ? 'registry'
    : isIncident
      ? 'incidents'
      : isRequest
        ? 'requests'
        : { experiment: 'experiments', study: 'studies' }[kind]

  return recordNav.find((item) => item.key === key) ?? null
}

interface OpenRecordPage {
  record: OpenRecord | null
  /** The sidebar page the record belongs under. */
  home: NavItem | null
}

/**
 * `/records/<id>` says nothing about what the record is, so the page's icon,
 * the sidebar and the + button read its model from here.
 */
export function useOpenRecord(pathname: string): OpenRecordPage {
  const recordId = /^\/records\/([^/?#]+)/.exec(pathname)?.[1] ?? ''

  const opened = useQuery({
    queryKey: notebookQueryKeys.record(recordId),
    queryFn: () => fetchRecord(notebookDataClient, recordId),
    enabled: Boolean(recordId),
  })

  const kind = opened.data?.kind ?? ''
  const model = useWorkspaceRecordModel(kind)

  const forms = useQuery({
    queryKey: requestKeys.forms,
    queryFn: () => fetchRequestForms(notebookDataClient),
    staleTime: 10_000,
    enabled: Boolean(kind),
  })

  const incidentLogs = useQuery({
    queryKey: qualityKeys.incidentModels,
    queryFn: () => fetchIncidentModels(notebookDataClient),
    staleTime: 60_000,
    enabled: Boolean(kind),
  })

  if (!kind || !recordId) return { record: null, home: null }

  const isRegistry = Boolean(model.data?.is_registry)
  const isIncident = Boolean(incidentLogs.data?.some((l) => l.key === kind))
  const list = isRegistry ? 'registry' : isIncident ? 'incident' : undefined

  return {
    record: { kind, list },
    home: recordHome({
      kind,
      isRegistry,
      isIncident,
      isRequest: Boolean(forms.data?.some((form) => form.model_key === kind)),
    }),
  }
}
