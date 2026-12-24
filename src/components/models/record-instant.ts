import { z } from 'zod'

import { defineInstantEntity } from '#/lib/instant'
import type { NotebookRecord } from '#/lib/notebook-data'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'

import { recordModelDetailQueryKeys } from './models-data'
import type { RecordModelRecord } from './models-data'

// Records on the shared save path (src/lib/instant/). One store of
// RecordModelRecord rows, the shape record pages and record-model lists fetch,
// so a change shows on the record page, its list row and any board at once.
//
// Import this only from lazily loaded `-*` modules and `-*-page` files: it
// brings TanStack DB with it.
export const recordEntity = defineInstantEntity<RecordModelRecord>({
  name: 'record',
  getKey: (row) => row.id,
  version: (row) => row.metadata_version ?? 0,
  // Someone else's change to a record: its page, its history and the
  // record-model lists (any kind, as the event doesn't carry one).
  live: {
    entityTypes: ['record'],
    keys: (event) => [
      recordModelDetailQueryKeys.record(event.entityUuid),
      recordModelDetailQueryKeys.timeline(event.entityUuid),
      ['ui-port', 'record-models', 'records'],
    ],
  },
})

// The record as the shared record page's shell fetches it (title, state
// line, ⋯ menu), a different shape from the details above. Live changes
// already refresh its query (notebookQueryKeys.record) in live-events.ts.
export const shellRecordEntity = defineInstantEntity<NotebookRecord>({
  name: 'shell-record',
  getKey: (row) => row.id,
  version: (row) => row.metadataVersion,
})

type JsonObject = NonNullable<RecordModelRecord['custom_fields']>

const now = () => new Date().toISOString()

// The guesses drawn before the server answers. Each mirrors what the matching
// api.* function writes; the server's row replaces it.
export const recordGuess = {
  // update_record_custom_fields merges the values into custom_fields.
  fields: (draft: RecordModelRecord, values: JsonObject) => {
    draft.custom_fields = { ...draft.custom_fields, ...values }
  },
  title: (draft: RecordModelRecord, title: string) => {
    draft.title = title
  },
  tags: (draft: RecordModelRecord, tags: string[]) => {
    draft.tags = tags
  },
  status: (draft: RecordModelRecord, status: string) => {
    draft.status = status
  },
  archive: (draft: RecordModelRecord) => {
    draft.archived_at = now()
  },
  restore: (draft: RecordModelRecord) => {
    draft.archived_at = null
  },
}

// A whole api.records row, as the record write functions return it. Run the
// server's answer through it in the save, then hand it to `recordFromWrite`.
export const recordWriteSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.string(),
    tags: z.array(z.string()),
    custom_fields: pipelineJsonObjectSchema.nullable().optional(),
    properties: pipelineJsonObjectSchema.nullable().optional(),
    updated_at: z.string(),
    archived_at: z.string().nullable(),
    metadata_version: z.number(),
    model_version_id: z.string().nullable().optional(),
  })
  .loose()

export type RecordWrite = z.infer<typeof recordWriteSchema>

// The written row as the row on screen. The model version comes from the row
// the save was made on: the write returns the bare record, without the
// joined version.
export function recordFromWrite(
  row: RecordWrite,
  confirmed: RecordModelRecord,
): RecordModelRecord {
  return {
    ...confirmed,
    title: row.title,
    status: row.status,
    tags: row.tags,
    custom_fields: row.custom_fields ?? null,
    properties: row.properties ?? null,
    updated_at: row.updated_at,
    archived_at: row.archived_at,
    metadata_version: row.metadata_version,
    model_version_id: row.model_version_id ?? confirmed.model_version_id,
  }
}
