import { z } from 'zod'
import { useQuery } from '@tanstack/react-query'

import type { DataClient } from '#/lib/data-client'

export function humanise(value: string): string {
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()

  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

let known = new Map<string, string>()

const modelNameSchema = z.object({ key: z.string(), name: z.string() })

export async function loadRecordKindNames(
  client: DataClient,
): Promise<Map<string, string>> {
  const rows = await client
    .list<unknown>('record_models', '?select=key,name')
    .catch(() => [])

  known = new Map(
    rows.flatMap((row) => {
      const model = modelNameSchema.safeParse(row)

      return model.success ? [[model.data.key, model.data.name] as const] : []
    }),
  )

  return known
}

export function recordKindName(kind: string): string {
  return known.get(kind) ?? humanise(kind)
}

export function isModelKind(kind: string): boolean {
  return known.has(kind)
}

export function resetRecordKindNames(): void {
  known = new Map()
}

export function useRecordKindNames(client: DataClient): void {
  useQuery({
    queryKey: ['record-kind-names'],
    queryFn: () => loadRecordKindNames(client),
    staleTime: 60_000,
  })
}
