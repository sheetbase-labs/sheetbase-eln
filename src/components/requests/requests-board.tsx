/**
 * Requests as a board: a column for each stage a request passes through,
 * grouped by what the stage means (not started, active, done, cancelled),
 * since requests of every form read the same way here.
 *
 * Dragging a card is the handler's decision on it: accept, complete or
 * decline (`decide_request`), so who may move a card, the note to the asker and
 * the Inbox message are the ones the Handle dialog gives. A request that has
 * been completed or declined is settled and stays where it is.
 */
import { useMemo } from 'react'

import { FlowBoard } from '#/components/inventory/record-board'
import type { BoardCard, BoardMoves } from '#/components/inventory/record-board'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import { categoryOf } from '#/lib/workflow-words'
import { requestStatusWord } from './requests-shared'
import { decideRequest, nextDecisions } from '#/lib/requests'
import type { RequestDecision, RequestRow } from '#/lib/requests'
import type { RecordWorkflow } from '#/lib/record-workflows'

const DECISIONS: readonly RequestDecision[] = [
  'accepted',
  'declined',
  'completed',
]

/** The stages as a workflow, so the board groups and words them as every board does. */
function requestStages(): RecordWorkflow {
  return {
    id: null,
    kind: 'request',
    source: 'built_in',
    preset: 'custom',
    needsReview: false,
    needsSignature: false,
    reasonWhenBackwards: false,
    requiredFields: [],
    movedBy: 'editors',
    version: 0,
    canManage: false,
    statuses: [
      ['requested', 'not_started'],
      ['accepted', 'active'],
      ['completed', 'done'],
      ['declined', 'cancelled'],
    ].map(([key, category], position) => ({
      key,
      label: requestStatusWord(key),
      // SAFETY: the pairs above name only the categories of the workflow.
      category: category as RecordWorkflow['statuses'][number]['category'],
      position,
      isInitial: key === 'requested',
      setBy: null,
    })),
  }
}

function decisionOf(key: string): RequestDecision | null {
  return DECISIONS.find((decision) => decision === key) ?? null
}

/**
 * The column a request sits in: its status when it is one of the four stages,
 * else the stage its lab's own status falls in by category.
 */
function stageOf(row: RequestRow): string {
  switch (categoryOf(row.kind, row.status)) {
    case 'done':
      return 'completed'
    case 'cancelled':
      return 'declined'
    case 'not_started':
      return 'requested'
    default:
      return 'accepted'
  }
}

const moves: BoardMoves = {
  block: (_card, from, column) => {
    const decision = decisionOf(column.status.key)

    return decision && nextDecisions(from).includes(decision)
      ? null
      : { reason: 'not_allowed' }
  },
  // A decline tells the asker why.
  asksWhy: (_card, _from, column) => column.status.key === 'declined',
  move: async (card, column, why) => {
    const decision = decisionOf(column.status.key)

    if (!decision) return

    await decideRequest(notebookDataClient, {
      recordId: card.id,
      decision,
      note: why ?? '',
    })
  },
}

export function RequestsBoard({
  rows,
  formNames,
  askerNames,
  handled,
  isLoading,
}: {
  rows: readonly RequestRow[]
  /** The form a request was made on, by its kind. */
  formNames: ReadonlyMap<string, { name: string }>
  /** Who asked, by user id. */
  askerNames: ReadonlyMap<string, string> | undefined
  /** The forms this person handles. */
  handled: ReadonlySet<string>
  isLoading: boolean
}) {
  const flow = useMemo(requestStages, [])

  const cards = useMemo<BoardCard[]>(
    () =>
      rows.map((row) => ({
        id: row.id,
        ref: row.identifier,
        title: row.title,
        status: stageOf(row),
        detail: formNames.get(row.kind)?.name ?? row.kind,
        person: {
          id: row.created_by_user_id,
          name: askerNames?.get(row.created_by_user_id) ?? '',
        },
        // Only a form's handlers decide, and only while it is open.
        still:
          !handled.has(row.kind) ||
          nextDecisions(row.status, row.kind).length === 0,
      })),
    [rows, formNames, askerNames, handled],
  )

  if (isLoading) return null

  return (
    <FlowBoard
      flow={flow}
      kind="record"
      label={t('requests.title')}
      cards={cards}
      canWrite={handled.size > 0}
      moves={moves}
    />
  )
}
