import { describe, expect, it } from 'vitest'
import type { core } from 'zod'

import { createDataClient } from '#/lib/data-client'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'

import { buildLabMoveProposal, isLabMoveProposalTool } from './cards.server'

const MOVE = {
  id: '6f1c3a52-6d2b-4c4e-9a0e-3d2f5b7c8a91',
  source: 'LabGuru',
  status: 'draft',
  item_count: 120,
  done_count: 0,
  failed_count: 0,
  created_at: '2026-12-24T10:00:00Z',
}

const urlOf = (input: Parameters<typeof fetch>[0]): URL =>
  input instanceof Request ? new URL(input.url) : new URL(input, 'http://x')

function context(moves: core.util.JSONType[]): LabToolContext {
  const fetchFixture: typeof fetch = async (input) =>
    Response.json(urlOf(input).pathname.endsWith('/lab_moves') ? moves : [])

  return {
    client: createDataClient(fetchFixture),
    workspaceId: 'ws',
    userId: 'me',
    timeZone: 'Europe/London',
    now: new Date('2026-12-24T10:00:00Z'),
  }
}

const args = { title: 'Start the move', summary: 'Bring the lab in.' }

describe('lab move cards', () => {
  it('knows its tools', () => {
    expect(isLabMoveProposalTool('sheetbase.labmove.start')).toBe(true)
    expect(isLabMoveProposalTool('sheetbase.labmove.get')).toBe(false)
  })

  it('starts a checked move and says how many items it saves', async () => {
    const outcome = await buildLabMoveProposal(
      'sheetbase.labmove.start',
      args,
      context([MOVE]),
    )

    expect(outcome.ok).toBe(true)

    if (!outcome.ok) return

    expect(outcome.proposal.action).toEqual({
      kind: 'lab_move.start',
      moveId: MOVE.id,
    })
    expect(outcome.proposal.changes[0].after).toContain('120 checked item(s)')
  })

  it('says why a move in the wrong state cannot be undone', async () => {
    const outcome = await buildLabMoveProposal(
      'sheetbase.labmove.undo',
      args,
      context([{ ...MOVE, status: 'running' }]),
    )

    expect(outcome).toEqual({
      ok: false,
      message: "The move from LabGuru is running, so it can't be undone now.",
    })
  })

  it('sends the person to the page when there is no move yet', async () => {
    const outcome = await buildLabMoveProposal(
      'sheetbase.labmove.start',
      args,
      context([]),
    )

    expect(outcome.ok ? '' : outcome.message).toContain('Move your lab in')
  })
})
