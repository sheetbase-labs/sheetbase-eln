import { useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { defineInstantEntity, useInstantSave } from '#/lib/instant'
import { notebookDataClient } from '#/lib/notebook-data'
import { decideRequest, messageOf, requestKeys } from '#/lib/requests'
import type { RequestDecision, RequestRow } from '#/lib/requests'

// Requests on the shared save path: the list, the board and the decide dialog
// draw the same row, so a decision shows on all of them at once.
//
// A request only moves forward (requested, then accepted, then completed or
// declined), so how far along it is serves as the version that only goes up.
const stageOf = (status: string) =>
  status === 'requested' ? 0 : status === 'accepted' ? 1 : 2

const LISTS = requestKeys.list([])

export const requestEntity = defineInstantEntity<RequestRow>({
  name: 'request',
  getKey: (row) => row.id,
  version: (row) => stageOf(row.status),
  live: {
    entityTypes: ['request'],
    // Only the lists: the forms and who handles them don't change with a request.
    keys: () => [LISTS],
  },
})

export interface RequestDecisionInput {
  id: string
  decision: RequestDecision
  note: string
  /** Who decides, for a page that names them. */
  by?: string
}

export function useDecideRequest(handlers: {
  /** The server call; the tests give their own. */
  decide?: typeof decideRequest
  onFailed?: (error: Error, input: RequestDecisionInput) => void
  onSaved?: (input: RequestDecisionInput) => void
}) {
  const queryClient = useQueryClient()

  return useInstantSave(requestEntity, {
    key: (input: RequestDecisionInput) => input.id,
    // What decide_request writes: the status is the decision itself.
    apply: (draft, input) => {
      draft.status = input.decision
      draft.decision_note = input.note.trim() || null
      draft.decided_at = new Date().toISOString()

      if (input.by) draft.decided_by = input.by
    },
    save: async (input, confirmed): Promise<RequestRow> => {
      await (handlers.decide ?? decideRequest)(notebookDataClient, {
        recordId: input.id,
        decision: input.decision,
        note: input.note,
      })

      return {
        ...confirmed,
        status: input.decision,
        decision_note: input.note.trim() || null,
        decided_at: new Date().toISOString(),
        decided_by: input.by ?? confirmed.decided_by,
      }
    },
    row: (row) => row,
    describeError: (error) =>
      messageOf(error, t('requests.decide.couldNotSave')),
    invalidates: () => [LISTS, ['work-items']],
    refetch: () => queryClient.invalidateQueries({ queryKey: LISTS }),
    onSaved: (_row, input) => handlers.onSaved?.(input),
    onFailed: (error, input) => handlers.onFailed?.(error, input),
  })
}
