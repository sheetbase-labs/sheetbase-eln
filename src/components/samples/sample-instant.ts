import { defineInstantEntity } from '#/lib/instant'
import type { SampleRecord } from '#/lib/samples'

// Samples on the shared save path: the record page, the list rows and the
// side panel all draw the same row, so a save shows everywhere at once.
export const sampleEntity = defineInstantEntity<SampleRecord>({
  name: 'sample',
  getKey: (row) => row.id,
  version: (row) => row.metadataVersion,
  // Sample pages and the samples list (only refetched while open). The tab
  // counts are left to their own refresh: counting is slow at scale.
  live: {
    entityTypes: ['record'],
    keys: (event) => [
      ['ui-port', 'sample', event.entityUuid],
      ['ui-port', 'sample-events', event.entityUuid],
      ['ui-port', 'samples', 'page', 'rows'],
    ],
  },
})

const now = () => new Date().toISOString()

// The guesses drawn before the server answers. Each mirrors what the
// matching api.*_sample function writes; the server's row replaces it.
export const sampleGuess = {
  edit: (
    draft: SampleRecord,
    input: {
      title?: string
      tags?: string[]
      properties?: Partial<
        Pick<
          SampleRecord,
          | 'notes'
          | 'holdCondition'
          | 'holdStartedAt'
          | 'holdDurationDays'
          | 'holdUntil'
          | 'allowedUseExperimentIds'
        >
      >
    },
  ) => {
    if (input.title != null) draft.title = input.title

    if (input.tags) draft.tags = input.tags

    // edit_sample merges properties and skips empty ones, so do the same.
    for (const [name, value] of Object.entries(input.properties ?? {}))
      if (value != null) Object.assign(draft, { [name]: value })
  },
  move: (draft: SampleRecord, location: string) => {
    draft.storageLocation = location
  },
  archive: (draft: SampleRecord) => {
    draft.archivedAt = now()
  },
  restore: (draft: SampleRecord) => {
    draft.archivedAt = null
  },
  quarantine: (draft: SampleRecord, reason: string) => {
    draft.status = 'quarantined'
    draft.quarantineReason = reason
    draft.quarantinedAt = now()
  },
  dispose: (draft: SampleRecord, reason: string) => {
    draft.status = 'disposed'
    draft.disposalReason = reason
    draft.disposedAt = now()
  },
}
