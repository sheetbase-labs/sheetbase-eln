import { useQuery } from '@tanstack/react-query'

import type { DataClient } from '#/lib/data-client'

/** Every dataset the person can read, for a dataset picker. */
export function useDatasetOptions(enabled: boolean, client: DataClient) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'trigger-dataset-options'],
    enabled,
    queryFn: async (): Promise<Array<{ id: string; label: string }>> => {
      const rows = await client.list<{
        id: string
        name: string
        display_id: string | null
      }>('datasets', '?select=id,name,display_id&order=name.asc')

      return rows.map((row) => ({
        id: row.id,
        label: row.display_id ? `${row.display_id} · ${row.name}` : row.name,
      }))
    },
    staleTime: 60_000,
  })
}
