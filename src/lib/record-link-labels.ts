import { useQuery } from '@tanstack/react-query'

import { z } from 'zod'

import { isLinkableObjectKind } from '#/lib/navigation'
import type { ObjectKind } from '#/lib/navigation'
import { notebookDataClient } from '#/lib/notebook-data'

export interface RecordLinkLabel {
  id: string
  kind: string
  identifier: string
  title: string
}

const IDS_PER_READ = 12

export type RecordLinkLabels = Readonly<
  Record<string, RecordLinkLabel | undefined>
>

export function recordLinkObjectKind(kind: string): ObjectKind {
  return isLinkableObjectKind(kind) ? kind : 'record'
}

export async function fetchRecordLinkLabels(
  ids: readonly string[],
): Promise<RecordLinkLabels> {
  const unique = [...new Set(ids)]
  const found: Record<string, RecordLinkLabel> = {}

  const chunks = Array.from(
    { length: Math.ceil(unique.length / IDS_PER_READ) },
    (_, index) =>
      unique.slice(index * IDS_PER_READ, (index + 1) * IDS_PER_READ),
  )

  const pages = await Promise.all(
    chunks.map((chunk) =>
      notebookDataClient.list<RecordLinkLabel>(
        'records',
        `?id=in.(${chunk.join(',')})&select=id,kind,identifier,title`,
      ),
    ),
  )

  for (const rows of pages) for (const row of rows) found[row.id] = row

  return found
}

const idSchema = z.string().min(1)

export function linkedRecordIds(values: readonly unknown[]): string[] {
  const ids = new Set<string>()

  for (const value of values) {
    for (const item of Array.isArray(value) ? value : [value]) {
      const id = idSchema.safeParse(item)

      if (id.success) ids.add(id.data)
    }
  }

  return [...ids]
}

export function useRecordLinkLabels(ids: readonly string[]) {
  const key = [...ids].sort()

  return useQuery({
    queryKey: ['record-link-labels', key],
    queryFn: () => fetchRecordLinkLabels(key),
    enabled: key.length > 0,
    staleTime: 60_000,
  })
}
