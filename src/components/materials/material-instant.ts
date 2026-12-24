import { materialListQueryKeys } from '#/components/materials/materials-data'
import { defineInstantEntity } from '#/lib/instant'
import type { Reagent } from '#/lib/reagent-data'

// Material lots on the shared save path: the list rows, the side panel and
// the lot's own page draw the same row, so a quarantine, restore or receipt
// shows everywhere at once.
//
// Import this only from lazily loaded `-*` modules and `-*-page` files: it
// brings TanStack DB with it.
export const reagentEntity = defineInstantEntity<Reagent>({
  name: 'reagent',
  getKey: (row) => row.id,
  version: (row) => row.metadataVersion,
  // Someone else's change to a record refreshes the materials lists.
  live: {
    entityTypes: ['record'],
    keys: () => [materialListQueryKeys.page],
  },
})

// The guesses drawn before the server answers. Each mirrors what
// api.record_reagent_movement writes; the server's row replaces it.
export const reagentGuess = {
  quarantine: (draft: Reagent) => {
    draft.status = 'quarantined'
  },
  restore: (draft: Reagent) => {
    draft.status = 'available'
  },
  archive: (draft: Reagent) => {
    draft.archivedAt = new Date().toISOString()
  },
  unarchive: (draft: Reagent) => {
    draft.archivedAt = null
  },
  receive: (draft: Reagent, quantity: number) => {
    draft.quantity = (draft.quantity ?? 0) + quantity
    draft.status = 'available'
  },
}
