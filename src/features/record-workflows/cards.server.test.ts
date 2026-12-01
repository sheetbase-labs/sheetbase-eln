import { describe, expect, it, vi } from 'vitest'
import type { core } from 'zod'

import { ASSISTANT_PROPOSE_TOOL_NAMES } from '#/lib/agent-tool-catalogue'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { createDataClient } from '#/lib/data-client'

import { runRecordWorkflowAction } from './cards-run'
import {
  buildMoveRecordProposal,
  isMoveRecordProposalTool,
  moveRecordProposalDefs,
} from './cards.server'
import { RECORD_MOVE_TOOL } from './operations'

const WS = '44444444-4444-4444-8444-444444444444'
const base = { title: 'Move it', summary: 'Start the run', record: 'EXP-1' }

const record = {
  id: '66666666-6666-4666-8666-666666666666',
  identifier: 'EXP-1',
  title: 'Run one',
  kind: 'report',
  status: 'backlog',
  project_id: null,
  metadata_version: 4,
  archived_at: null,
  assignee_user_id: null,
}

const workflow = {
  id: 'w',
  kind: 'report',
  source: 'kind',
  preset: 'custom',
  needsReview: false,
  needsSignature: false,
  reasonWhenBackwards: true,
  requiredFields: [],
  movedBy: 'editors',
  version: 1,
  canManage: false,
  statuses: [
    {
      key: 'backlog',
      label: 'Backlog',
      category: 'not_started',
      position: 0,
      isInitial: true,
      setBy: null,
    },
    {
      key: 'doing',
      label: 'Doing',
      category: 'active',
      position: 1,
      isInitial: false,
      setBy: null,
    },
    {
      key: 'checking',
      label: 'Checking',
      category: 'in_review',
      position: 2,
      isInitial: false,
      setBy: 'review',
    },
  ],
}

function context(rows: Record<string, core.util.JSONType>): LabToolContext {
  const fetchFixture: typeof fetch = async (input) => {
    const target = input instanceof Request ? input.url : input
    const name = new URL(target, 'http://localhost').pathname.split('/').at(-1)

    return Response.json(rows[name ?? ''] ?? [])
  }

  return {
    client: createDataClient(fetchFixture),
    workspaceId: WS,
    userId: 'me',
    timeZone: 'Europe/London',
  }
}

const ctx = () => context({ records: [record], record_workflow: workflow })

describe('the move card', () => {
  it('is the tool the operation declares, offered and known', () => {
    expect(isMoveRecordProposalTool(RECORD_MOVE_TOOL)).toBe(true)
    expect(ASSISTANT_PROPOSE_TOOL_NAMES).toContain(RECORD_MOVE_TOOL)
    expect(
      moveRecordProposalDefs().map((def) => def.name.replaceAll('__', '.')),
    ).toEqual([RECORD_MOVE_TOOL])
  })

  it('names the lab’s word for the status and moves nothing itself', async () => {
    const out = await buildMoveRecordProposal(
      RECORD_MOVE_TOOL,
      { ...base, status: 'doing' },
      ctx(),
    )

    expect(out).toMatchObject({
      ok: true,
      proposal: {
        changes: [{ label: 'Status', before: 'Backlog', after: 'Doing' }],
        action: {
          kind: 'record_workflow.move',
          recordId: record.id,
          status: 'doing',
          expectedMetadataVersion: 4,
        },
      },
    })
  })

  it('finds a status by its label, any case', async () => {
    const out = await buildMoveRecordProposal(
      RECORD_MOVE_TOOL,
      { ...base, status: 'DOING' },
      ctx(),
    )

    expect(out).toMatchObject({
      ok: true,
      proposal: { action: { status: 'doing' } },
    })
  })

  it('refuses a status only a review sets, an unknown one and the one it is in', async () => {
    const review = await buildMoveRecordProposal(
      RECORD_MOVE_TOOL,
      { ...base, status: 'checking' },
      ctx(),
    )

    const unknown = await buildMoveRecordProposal(
      RECORD_MOVE_TOOL,
      { ...base, status: 'nowhere' },
      ctx(),
    )

    const same = await buildMoveRecordProposal(
      RECORD_MOVE_TOOL,
      { ...base, status: 'backlog' },
      ctx(),
    )

    expect(review).toMatchObject({
      ok: false,
      message: expect.stringContaining('review'),
    })
    expect(unknown).toMatchObject({
      ok: false,
      message: expect.stringContaining('Backlog, Doing, Checking'),
    })
    expect(same).toMatchObject({
      ok: false,
      message: expect.stringContaining('already Backlog'),
    })
  })

  it('runs as the person, with the reason', async () => {
    const rpc = vi.fn().mockResolvedValue([])

    const result = await runRecordWorkflowAction(
      { rpc },
      {
        kind: 'record_workflow.move',
        recordId: record.id,
        status: 'doing',
        expectedMetadataVersion: 4,
        reason: 'Reagent arrived',
      },
    )

    expect(rpc).toHaveBeenCalledWith('move_record', {
      p_record_id: record.id,
      p_to_status: 'doing',
      p_expected_metadata_version: 4,
      p_reason: 'Reagent arrived',
    })
    expect(result).toEqual({ openHref: `/records/${record.id}` })
  })
})
