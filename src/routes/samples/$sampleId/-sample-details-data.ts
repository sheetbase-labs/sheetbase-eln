import { useQuery } from '@tanstack/react-query'

import type { DataClient } from '#/lib/data-client'
import { chunkIds } from '#/lib/chunk-ids'
import { notebookDataClient } from '#/lib/notebook-data'
import type { RecordWire } from '#/lib/notebook-data'

export function formatVolume(
  value: number | null | undefined,
  unit: string | null,
): string {
  if (value == null) return '—'
  const amount = value.toLocaleString('en-GB', { maximumFractionDigits: 2 })

  return unit ? `${amount} ${unit}` : amount
}

export function usePurposeRecords(purposeIds: string[]) {
  const ids = Array.from(new Set(purposeIds.filter(Boolean)))

  return useQuery({
    queryKey: ['ui-port', 'sample-purpose-records', ids.join(',')],
    enabled: ids.length > 0,
    queryFn: async () => {
      const rows = (
        await Promise.all(
          chunkIds(ids).map((group) =>
            notebookDataClient.list<RecordWire>(
              'records',
              `?id=in.(${group.join(',')})&select=id,identifier,title,kind`,
            ),
          ),
        )
      ).flat()

      return new Map(rows.map((row) => [row.id, row]))
    },
  })
}

export function useSampleProject(
  projectId: string | null,
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: ['ui-port', 'sample-project', projectId],
    enabled: Boolean(projectId),
    queryFn: async () => {
      const rows = await client.list<{ id: string; title: string }>(
        'projects',
        `?id=eq.${projectId}&select=id,title`,
      )

      return rows[0] ?? null
    },
  })
}
