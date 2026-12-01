// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { core } from 'zod'

import { ASSISTANT_PROPOSE_TOOL_NAMES } from '#/lib/agent-tool-catalogue'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { createDataClient } from '#/lib/data-client'

import { WORKFLOW_SETTINGS_TOOL_NAMES } from './settings-cards'
import type { WorkflowSettingsAction } from './settings-cards'
import { runWorkflowSettingsAction } from './settings-cards-run'
import {
  buildWorkflowSettingsProposal,
  isWorkflowSettingsProposalTool,
  workflowSettingsProposalDefs,
} from './settings-cards.server'

const WS = '55555555-5555-4555-8555-555555555555'
const base = { title: 'T', summary: 'S' }

const st = (
  key: string,
  label: string,
  category: string,
  extra: Record<string, core.util.JSONType> = {},
) => ({
  key,
  label,
  category,
  position: 0,
  isInitial: key === 'draft',
  setBy: null,
  ...extra,
})

const REPORT = {
  id: 'w1',
  kind: 'report',
  source: 'kind',
  preset: 'reviewed',
  needsReview: true,
  needsSignature: false,
  reasonWhenBackwards: true,
  requiredFields: [],
  movedBy: 'editors',
  version: 4,
  canManage: true,
  statuses: [
    st('draft', 'Draft', 'not_started'),
    st('in_progress', 'In progress', 'active'),
    st('returned', 'Changes requested', 'active', { setBy: 'return' }),
    st('in_review', 'In review', 'in_review', { setBy: 'review' }),
    st('approved', 'Approved', 'done', { setBy: 'approval' }),
    st('cancelled', 'Cancelled', 'cancelled'),
  ],
}

function overview(over: Record<string, core.util.JSONType> = {}) {
  return {
    level: 'manage',
    canManage: true,
    regulatedLab: false,
    default: null,
    kinds: [
      {
        kind: 'report',
        label: 'Report',
        source: 'kind',
        preset: 'reviewed',
        statusCount: 6,
        records: 7,
      },
      {
        kind: 'study',
        label: 'Study',
        source: 'built_in',
        preset: 'custom',
        statusCount: 6,
        records: 2,
      },
    ],
    ...over,
  }
}

function context(
  answers: Record<string, core.util.JSONType>,
  calls: { name: string; body: string }[] = [],
): LabToolContext {
  const fetchFixture: typeof fetch = async (input, init) => {
    const target = input instanceof Request ? input.url : input

    const name =
      new URL(target, 'http://localhost').pathname.split('/').at(-1) ?? ''

    calls.push({ name, body: await new Response(init?.body).text() })

    if (!(name in answers))
      return Response.json({ message: 'no' }, { status: 400 })

    return Response.json(answers[name])
  }

  return {
    client: createDataClient(fetchFixture),
    workspaceId: WS,
    userId: 'me',
    timeZone: 'Europe/London',
  }
}

const answers = (
  over: Record<string, core.util.JSONType> = {},
  kindWorkflow: Record<string, core.util.JSONType> = REPORT,
) => ({
  record_workflow_overview: overview(),
  record_workflow: kindWorkflow,
  record_workflow_preview: {
    kind: 'report',
    preset: null,
    workflow: null,
    counts: [
      { key: 'in_review', label: 'In review', category: 'in_review', count: 3 },
      { key: 'approved', label: 'Approved', category: 'done', count: 4 },
    ],
    moves: [],
    needsReason: false,
  },
  ...over,
})

const CHANGE = 'sheetbase.record_workflow.change'
const PRESET = 'sheetbase.record_workflow.preset'
const DEFAULT = 'sheetbase.record_workflow.use_default'

describe('record workflow cards', () => {
  it('rejects malformed input for every tool', async () => {
    for (const name of WORKFLOW_SETTINGS_TOOL_NAMES) {
      if (!isWorkflowSettingsProposalTool(name))
        throw new Error(`Unknown ${name}`)
      expect(
        (await buildWorkflowSettingsProposal(name, null, context(answers())))
          .ok,
      ).toBe(false)
    }
  })

  it('offers a definition for every tool the operations declare', () => {
    const defs = workflowSettingsProposalDefs().map((def) =>
      def.name.replaceAll('__', '.'),
    )

    expect([...defs].sort()).toEqual([...WORKFLOW_SETTINGS_TOOL_NAMES].sort())

    for (const name of WORKFLOW_SETTINGS_TOOL_NAMES) {
      expect(ASSISTANT_PROPOSE_TOOL_NAMES).toContain(name)
    }
  })

  it('adds, renames and moves statuses in one card, with the version it started from', async () => {
    const built = await buildWorkflowSettingsProposal(
      CHANGE,
      {
        ...base,
        kind: 'report',
        addStatuses: [{ name: 'Proofreading', category: 'active' }],
        renameStatuses: [{ from: 'In progress', to: 'Writing' }],
      },
      context(answers()),
    )

    expect(built.ok).toBe(true)

    if (!built.ok) return

    // SAFETY: the card builds a change action for this tool name.
    const action = built.proposal.action as WorkflowSettingsAction

    expect(built.proposal.target).toBe('Report')
    expect(built.proposal.changes.map((c) => c.label)).toEqual([
      'Rename',
      'Add status',
    ])
    expect(action).toMatchObject({
      kind: 'record_workflow.change',
      workflowKind: 'report',
      expectedVersion: 4,
      remap: null,
      reason: null,
    })

    if (action.kind !== 'record_workflow.change') return
    expect(action.payload.statuses.map((s) => s.label)).toEqual([
      'Draft',
      'Writing',
      'Changes requested',
      'Proofreading',
      'In review',
      'Approved',
      'Cancelled',
    ])
    // The renamed status keeps its key, the new one has none.
    expect(action.payload.statuses[1]).toMatchObject({ key: 'in_progress' })
    expect(action.payload.statuses[3]).not.toHaveProperty('key')
  })

  it('says where the records of a removed status go', async () => {
    const built = await buildWorkflowSettingsProposal(
      CHANGE,
      {
        ...base,
        kind: 'report',
        removeStatuses: [{ name: 'In review', moveRecordsTo: 'In progress' }],
      },
      context(answers({}, { ...REPORT, needsReview: false })),
    )

    expect(built.ok).toBe(true)

    if (!built.ok) return
    expect(built.proposal.changes).toContainEqual({
      label: 'Remove status',
      before: 'In review',
      after: '3 records move to In progress',
    })
    expect(built.proposal.action).toMatchObject({
      remap: { in_review: 'in_progress' },
    })
  })

  it('refuses a status that does not exist, and a change that changes nothing', async () => {
    const missing = await buildWorkflowSettingsProposal(
      CHANGE,
      { ...base, kind: 'report', renameStatuses: [{ from: 'Nope', to: 'X' }] },
      context(answers()),
    )

    expect(missing).toMatchObject({ ok: false })

    const nothing = await buildWorkflowSettingsProposal(
      CHANGE,
      { ...base, kind: 'report', needsReview: true },
      context(answers()),
    )

    expect(nothing).toMatchObject({
      ok: false,
      message: 'Nothing would change.',
    })
  })

  it('will not draw a workflow a person has no right to change', async () => {
    for (const [name, args] of [
      [CHANGE, { ...base, kind: 'report', needsReview: false }],
      [PRESET, { ...base, kind: 'report', preset: 'simple' }],
      [DEFAULT, { ...base, kind: 'report' }],
    ] as const) {
      const built = await buildWorkflowSettingsProposal(
        name,
        args,
        context(
          answers({ record_workflow_overview: overview({ canManage: false }) }),
        ),
      )

      expect(built).toMatchObject({ ok: false })
      expect(JSON.stringify(built)).toContain('Workflows setting')
    }

    // A role with no access to the area at all cannot even read the overview.
    const none = await buildWorkflowSettingsProposal(
      CHANGE,
      { ...base, kind: 'report', needsReview: false },
      context({}),
    )

    expect(none).toMatchObject({ ok: false })
  })

  it('needs a kind with its own workflow to change statuses', async () => {
    const built = await buildWorkflowSettingsProposal(
      CHANGE,
      { ...base, kind: 'study', needsReview: true },
      context(
        answers(
          {},
          { ...REPORT, kind: 'study', source: 'built_in', version: 0 },
        ),
      ),
    )

    expect(built).toMatchObject({ ok: false })
    expect(JSON.stringify(built)).toContain('preset first')
  })

  it('asks for a reason before turning off a signature or, in a regulated lab, review', async () => {
    const signed = {
      ...REPORT,
      needsSignature: true,
      statuses: [
        ...REPORT.statuses,
        st('signed', 'Signed', 'done', { setBy: 'signature' }),
      ],
    }

    const noReason = await buildWorkflowSettingsProposal(
      CHANGE,
      { ...base, kind: 'report', needsSignature: false },
      context(answers({}, signed)),
    )

    expect(noReason).toMatchObject({ ok: false })
    expect(JSON.stringify(noReason)).toContain('reason')

    const withReason = await buildWorkflowSettingsProposal(
      CHANGE,
      {
        ...base,
        kind: 'report',
        needsSignature: false,
        reason: 'Process development only',
      },
      context(answers({}, signed)),
    )

    expect(withReason).toMatchObject({
      ok: true,
      proposal: { action: { reason: 'Process development only' } },
    })

    // Review alone is only guarded in a regulated lab.
    const plain = await buildWorkflowSettingsProposal(
      CHANGE,
      { ...base, kind: 'report', needsReview: false },
      context(answers()),
    )

    expect(plain).toMatchObject({
      ok: true,
      proposal: { action: { reason: null } },
    })

    const regulated = await buildWorkflowSettingsProposal(
      CHANGE,
      { ...base, kind: 'report', needsReview: false },
      context(
        answers({ record_workflow_overview: overview({ regulatedLab: true }) }),
      ),
    )

    expect(regulated).toMatchObject({ ok: false })
  })

  it('proposes a preset with where the records move', async () => {
    const built = await buildWorkflowSettingsProposal(
      PRESET,
      { ...base, kind: 'default', preset: 'simple' },
      context(
        answers({
          record_workflow_preview: {
            kind: null,
            preset: 'simple',
            workflow: {
              statuses: [],
              needsReview: false,
              needsSignature: false,
            },
            counts: [],
            moves: [
              {
                from: 'approved',
                fromLabel: 'Approved',
                to: 'completed',
                toLabel: 'Done',
                count: 4,
              },
            ],
            needsReason: false,
          },
        }),
      ),
    )

    expect(built).toMatchObject({
      ok: true,
      proposal: {
        target: 'Workspace default',
        deepLink: '/settings/lab/record-workflows?kind=default',
        action: {
          kind: 'record_workflow.preset',
          workflowKind: null,
          preset: 'simple',
          reason: null,
        },
      },
    })

    if (!built.ok) return
    expect(built.proposal.changes).toContainEqual({
      label: '4 records',
      before: 'Approved',
      after: 'Done',
    })
  })

  it('needs a reason for a preset that lowers a regulated lab', async () => {
    const lowering = answers({
      record_workflow_preview: {
        kind: 'report',
        preset: 'simple',
        workflow: { statuses: [], needsReview: false, needsSignature: false },
        counts: [],
        moves: [],
        needsReason: true,
      },
    })

    expect(
      await buildWorkflowSettingsProposal(
        PRESET,
        { ...base, kind: 'report', preset: 'simple' },
        context(lowering),
      ),
    ).toMatchObject({ ok: false })
    expect(
      await buildWorkflowSettingsProposal(
        PRESET,
        { ...base, kind: 'report', preset: 'simple', reason: 'Not a GMP lab' },
        context(lowering),
      ),
    ).toMatchObject({
      ok: true,
      proposal: { action: { reason: 'Not a GMP lab' } },
    })
  })

  it('hands a kind back to the default only if it has its own', async () => {
    expect(
      await buildWorkflowSettingsProposal(
        DEFAULT,
        { ...base, kind: 'report' },
        context(answers()),
      ),
    ).toMatchObject({
      ok: true,
      proposal: {
        action: {
          kind: 'record_workflow.use_default',
          workflowKind: 'report',
          reason: null,
        },
      },
    })
    expect(
      await buildWorkflowSettingsProposal(
        DEFAULT,
        { ...base, kind: 'study' },
        context(answers({}, { ...REPORT, kind: 'study', source: 'workspace' })),
      ),
    ).toMatchObject({ ok: false })
    expect(
      await buildWorkflowSettingsProposal(
        DEFAULT,
        { ...base, kind: 'default' },
        context(answers()),
      ),
    ).toMatchObject({ ok: false })
  })

  it('asks for a reason to hand a kind back when that turns review off in a regulated lab', async () => {
    const needing = answers({
      record_workflow_preview: {
        kind: 'report',
        preset: null,
        workflow: null,
        counts: [],
        moves: [
          {
            from: 'approved',
            to: 'completed',
            count: 4,
            fromLabel: 'Approved',
            toLabel: 'Completed',
          },
        ],
        needsReason: true,
      },
    })

    expect(
      await buildWorkflowSettingsProposal(
        DEFAULT,
        { ...base, kind: 'report' },
        context(needing),
      ),
    ).toMatchObject({ ok: false })

    expect(
      await buildWorkflowSettingsProposal(
        DEFAULT,
        { ...base, kind: 'report', reason: 'Reports are not GMP here' },
        context(needing),
      ),
    ).toMatchObject({
      ok: true,
      proposal: {
        action: {
          kind: 'record_workflow.use_default',
          workflowKind: 'report',
          reason: 'Reports are not GMP here',
        },
      },
    })
  })

  it('runs each action as the same RPC the page calls', async () => {
    const calls: { name: string; body: string }[] = []

    const client = context(
      {
        save_record_workflow: {},
        apply_record_workflow_preset: {},
        remove_record_workflow: {},
      },
      calls,
    ).client

    await runWorkflowSettingsAction(client, {
      kind: 'record_workflow.change',
      workflowKind: 'report',
      payload: {
        statuses: [],
        needsReview: false,
        needsSignature: false,
        reasonWhenBackwards: true,
        requiredFields: [],
        movedBy: 'editors',
      },
      expectedVersion: 4,
      remap: { a: 'b' },
      reason: null,
    }).catch(() => undefined)
    await runWorkflowSettingsAction(client, {
      kind: 'record_workflow.preset',
      workflowKind: null,
      preset: 'regulated',
      reason: null,
    }).catch(() => undefined)
    await runWorkflowSettingsAction(client, {
      kind: 'record_workflow.use_default',
      workflowKind: 'report',
      reason: 'Reports are not GMP here',
    }).catch(() => undefined)

    expect(calls.map((c) => c.name)).toEqual([
      'save_record_workflow',
      'apply_record_workflow_preset',
      'remove_record_workflow',
    ])
    expect(JSON.parse(calls[0].body)).toMatchObject({
      p_kind: 'report',
      p_expected_version: 4,
      p_remap: { a: 'b' },
    })
    expect(JSON.parse(calls[1].body)).toMatchObject({
      p_kind: null,
      p_preset: 'regulated',
    })
    expect(JSON.parse(calls[2].body)).toMatchObject({
      p_kind: 'report',
      p_reason: 'Reports are not GMP here',
    })
  })
})
