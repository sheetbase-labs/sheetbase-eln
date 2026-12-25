import { useQuery } from '@tanstack/react-query'

import { useInstantRow } from '#/lib/instant'
import { notebookDataClient } from '#/lib/notebook-data'
import { fetchRequest, requestKeys } from '#/lib/requests'

import { requestEntity } from './request-instant'
import { useRequestForms } from './request-form-dialog'

/** The request behind a record, or null when its kind takes no requests. */
export function useRequest(recordId: string, kind: string) {
  const forms = useRequestForms()
  const form = forms.data?.find((item) => item.model_key === kind) ?? null

  const query = useQuery({
    queryKey: requestKeys.one(recordId),
    queryFn: () => fetchRequest(notebookDataClient, recordId),
    enabled: form !== null,
    staleTime: 10_000,
  })

  // With a decision in flight drawn over it.
  const request = useInstantRow(requestEntity, query.data ?? undefined)

  return { form, request: form ? (request ?? null) : null }
}
