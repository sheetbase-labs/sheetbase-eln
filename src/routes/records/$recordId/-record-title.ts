import { useMemo } from 'react'

import { defineInstantEntity, useInstantRow } from '#/lib/instant'

// A record's name on the shared save path. The record shell, the notebook
// page and the experiment page each fetch the record in their own shape, so
// each puts its name in here and draws the name back out: a rename in the
// title field shows in the pane title, breadcrumb and heading at once, and
// goes back on all of them if the save is refused.
export interface RecordTitle {
  id: string
  title: string
  tags: string[]
  updatedAt: string
}

export const recordTitleEntity = defineInstantEntity<RecordTitle>({
  name: 'record-title',
  getKey: (row) => row.id,
  // The rename doesn't send a version, so the time it last changed orders
  // a slow fetch against a save.
  version: (row) => Date.parse(row.updatedAt),
})

// A fetched records row (snake case) as a RecordTitle, or null until loaded.
export function titleOfRow(
  row:
    | { id: string; title: string; tags: string[] | null; updated_at: string }
    | null
    | undefined,
): RecordTitle | null {
  return row
    ? {
        id: row.id,
        title: row.title,
        tags: row.tags ?? [],
        updatedAt: row.updated_at,
      }
    : null
}

// The name to show for this record: the fetched one, or a rename still in
// flight.
export function useShownTitle(record: RecordTitle): string
export function useShownTitle(record: RecordTitle | null): string | undefined
export function useShownTitle(record: RecordTitle | null): string | undefined {
  const id = record?.id
  const title = record?.title
  const updatedAt = record?.updatedAt
  // Tags by content: callers rebuild the array on every render.
  const tagList = record?.tags.join('\n') ?? ''

  const row = useMemo(
    () =>
      id != null && title != null && updatedAt != null
        ? { id, title, tags: tagList ? tagList.split('\n') : [], updatedAt }
        : null,
    [id, title, tagList, updatedAt],
  )

  return useInstantRow(recordTitleEntity, row)?.title ?? title
}
