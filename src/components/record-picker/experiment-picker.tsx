import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import { PickerSelect } from '#/components/record-picker/entity-picker'
import type {
  PickerOption,
  PickerSearchResult,
} from '#/components/record-picker/entity-picker'
import {
  recordOption,
  recordSearch,
} from '#/components/record-picker/entity-options'
import { notebookDataClient } from '#/lib/notebook-data'
import type { DataClient } from '#/lib/data-client'

const searchExperiments = recordSearch(['Experiment'])

function experimentSearch(client: DataClient) {
  return async (q: string): Promise<PickerSearchResult> => {
    if (q.trim()) return searchExperiments(q)

    const rows = await client.list<ExperimentChoice>(
      'records',
      '?kind=eq.experiment&deleted_at=is.null&archived_at=is.null&order=updated_at.desc&limit=50&select=id,identifier,title',
    )

    return {
      options: rows.map((r) => ({ ...recordOption(r), group: 'Latest' })),
      recent: true,
    }
  }
}

export interface ExperimentChoice {
  id: string
  identifier: string
  title: string
}

export function ExperimentPicker({
  value,
  onChange,
  experiments,
  placeholder,
  clearLabel,
  client = notebookDataClient,
  disabled,
}: {
  value: string
  onChange: (id: string) => void
  experiments?: ExperimentChoice[]
  placeholder?: string
  clearLabel?: string
  client?: DataClient
  disabled?: boolean
}) {
  const search = useMemo(() => experimentSearch(client), [client])

  const options = useMemo(
    () => experiments?.map((e) => recordOption(e)),
    [experiments],
  )

  const known = experiments?.some((e) => e.id === value) ?? false

  const stored = useQuery({
    queryKey: ['ui-port', 'experiment-picker', 'selected', value],
    enabled: Boolean(value) && !known && experiments === undefined,
    staleTime: 60_000,
    queryFn: async (): Promise<PickerOption | null> => {
      const rows = await client.list<ExperimentChoice>(
        'records',
        `?id=eq.${encodeURIComponent(value)}&select=id,identifier,title&limit=1`,
      )

      return rows[0] ? recordOption(rows[0]) : null
    },
  })

  return (
    <PickerSelect
      noun="experiment"
      value={value}
      onChange={(id) => onChange(id)}
      options={options}
      search={options ? undefined : search}
      selected={stored.data ?? undefined}
      placeholder={placeholder}
      clearLabel={clearLabel}
      disabled={disabled}
    />
  )
}
