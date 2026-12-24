import { useQuery } from '@tanstack/react-query'

import { sampleEntity } from '#/components/samples/sample-instant'
import type { DataClient } from '#/lib/data-client'
import { useInstantRow } from '#/lib/instant'
import { notebookDataClient } from '#/lib/notebook-data'
import { fetchSample } from '#/lib/samples'
import { sampleQueryKey } from '#/routes/samples/-sample-keys'

export function useSampleRecord(
  recordId: string,
  client: DataClient = notebookDataClient,
) {
  const query = useQuery({
    queryKey: sampleQueryKey(recordId),
    queryFn: () => fetchSample(client, recordId),
  })

  // The server's row with any save still in flight drawn over it.
  const data = useInstantRow(sampleEntity, query.data)

  return { ...query, data }
}
