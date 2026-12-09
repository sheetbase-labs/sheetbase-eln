import { useQuery } from '@tanstack/react-query'

import { useLinkedSequences } from '#/components/sequence/use-linked-sequences'
import {
  fetchLinksForRecord,
  fetchRevisionsForRecord,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { fetchSignaturesForRecord, signatureQueryKeys } from '#/lib/signatures'

/** Counts for the record tabs; light enough to load before the notebook. */
export function useRecordPanelData(recordId: string) {
  const links = useQuery({
    queryKey: notebookQueryKeys.links(recordId),
    queryFn: () => fetchLinksForRecord(notebookDataClient, recordId),
  })

  const revisions = useQuery({
    queryKey: notebookQueryKeys.revisions(recordId),
    queryFn: () => fetchRevisionsForRecord(notebookDataClient, recordId),
  })

  const signatures = useQuery({
    queryKey: signatureQueryKeys.forRecord(recordId),
    queryFn: () => fetchSignaturesForRecord(notebookDataClient, recordId),
  })

  const sequences = useLinkedSequences(recordId)

  return { links, revisions, signatures, sequences }
}
