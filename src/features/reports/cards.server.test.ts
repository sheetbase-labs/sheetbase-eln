import { describe, expect, it } from 'vitest'
import type { core } from 'zod'

import { ASSISTANT_PROPOSE_TOOL_NAMES } from '#/lib/agent-tool-catalogue'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { createDataClient } from '#/lib/data-client'

import {
  REPORTS_PROPOSE_TOOL_NAMES,
  REPORT_DRAFT_TOOL,
  REPORT_SCHEDULE_ACTIVE_TOOL,
  REPORT_SCHEDULE_SAVE_TOOL,
  REPORT_SECTIONS_REORDER_TOOL,
  REPORT_SECTION_UPDATE_TOOL,
  REPORT_SECTION_ADD_TOOL,
  REPORT_SECTION_BIND_TOOL,
  REPORT_SECTION_COMPARE_TOOL,
  REPORT_UPDATE_TOOL,
} from './cards'
import { runReportsAction } from './cards-run'
import { buildReportsProposal, reportsProposalDefs } from './cards.server'

const base = { title: 'T', summary: 'S' }

const urlOf = (input: Parameters<typeof fetch>[0]): URL =>
  input instanceof Request ? new URL(input.url) : new URL(input, 'http://x')

function context(
  tables: Record<string, core.util.JSONType[]>,
  rpcs: Record<string, core.util.JSONType> = {},
): LabToolContext {
  const fetchFixture: typeof fetch = async (input) => {
    const url = urlOf(input)
    const last = url.pathname.split('/').at(-1) ?? ''

    return Response.json(
      url.pathname.includes('/rpc/')
        ? (rpcs[last] ?? null)
        : (tables[last] ?? []),
    )
  }

  return {
    client: createDataClient(fetchFixture),
    workspaceId: 'ws',
    userId: 'me',
    timeZone: 'Europe/London',
  }
}

const report = {
  id: 'r1',
  record_id: 'rec1',
  title: 'Stability summary',
  document_identifier: 'RPT-0007',
  status: 'draft',
}

const sections = [
  {
    id: 's1',
    title: 'Method',
    position: 1,
    section_type: 'text',
    description: null,
  },
  {
    id: 's2',
    title: 'Results',
    position: 2,
    section_type: 'chart',
    description: null,
  },
]

function recorder(reply: core.util.JSONType = {}) {
  const calls: { name: string; body: string }[] = []

  const fetchFixture: typeof fetch = async (input, init) => {
    calls.push({
      name: urlOf(input).pathname.split('/').at(-1) ?? '',
      body: init?.body instanceof Object ? '' : (init?.body ?? ''),
    })

    return Response.json(reply)
  }

  return { client: createDataClient(fetchFixture), calls }
}

describe('the report cards', () => {
  it('offers every tool, and every tool is on the gateway allowlist', () => {
    expect(
      reportsProposalDefs().map((def) => def.name.replaceAll('__', '.')),
    ).toEqual([...REPORTS_PROPOSE_TOOL_NAMES])

    for (const name of REPORTS_PROPOSE_TOOL_NAMES) {
      expect(ASSISTANT_PROPOSE_TOOL_NAMES, name).toContain(name)
    }
  })

  it('finds a report by its document number', async () => {
    const result = await buildReportsProposal(
      REPORT_UPDATE_TOOL,
      { ...base, report: 'RPT-0007', status: 'in_review' },
      context({ report_definitions: [report] }),
    )

    if (!result.ok) throw new Error(result.message)
    expect(result.proposal.action).toMatchObject({
      kind: 'report.update',
      id: 'r1',
      status: 'in_review',
    })
  })

  it('never proposes approving or publishing a report', () => {
    const [def] = reportsProposalDefs().filter(
      (each) => each.name === REPORT_UPDATE_TOOL.replaceAll('.', '__'),
    )

    expect(JSON.stringify(def.parameters)).not.toContain('published')
    expect(JSON.stringify(def.parameters)).not.toContain('approved')
  })

  it('reorders sections only when all are named', async () => {
    const ctx = context({
      report_definitions: [report],
      report_sections: sections,
    })

    const partial = await buildReportsProposal(
      REPORT_SECTIONS_REORDER_TOOL,
      { ...base, report: 'RPT-0007', order: ['Results'] },
      ctx,
    )

    expect(partial.ok).toBe(false)

    const full = await buildReportsProposal(
      REPORT_SECTIONS_REORDER_TOOL,
      { ...base, report: 'RPT-0007', order: ['Results', 'Method'] },
      ctx,
    )

    if (!full.ok) throw new Error(full.message)
    expect(full.proposal.action).toMatchObject({
      kind: 'report.sections_reorder',
      sectionIds: ['s2', 's1'],
    })
  })

  it('adds a section before one with no title, and leaves other blocks’ words alone', async () => {
    const untitled = (id: string, description: string, type: string) => ({
      id,
      title: '',
      position: 1,
      section_type: 'text',
      source_type: 'free_text',
      description,
      content: { type },
    })

    const added = await buildReportsProposal(
      REPORT_SECTION_ADD_TOOL,
      { ...base, report: 'RPT-0007', section: 'Aim', before: 'It held' },
      context({
        report_definitions: [report],
        report_sections: [untitled('s3', 'It held at 40 LMH.', 'rich_text')],
      }),
    )

    if (!added.ok) throw new Error(added.message)
    expect(added.proposal.action).toMatchObject({ title: 'Aim', position: 1 })

    const changed = await buildReportsProposal(
      REPORT_SECTION_UPDATE_TOOL,
      {
        ...base,
        report: 'RPT-0007',
        section: 'Sign',
        description: 'Signed',
      },
      context({
        report_definitions: [report],
        report_sections: [untitled('s4', '- [ ] Sign', 'checklist')],
      }),
    )

    expect(changed).toMatchObject({
      ok: false,
      message: expect.stringContaining('checklist'),
    })
  })

  it('points a section at the submitted version of an experiment', async () => {
    const ctx = context({
      report_definitions: [report],
      report_sections: [sections[1]],
      records: [
        {
          id: 'e1',
          identifier: 'EXP-0012',
          title: 'Run',
          kind: 'experiment',
          metadata_version: 1,
        },
      ],
      revisions: [
        {
          id: 'v1',
          structure_version: 2,
          block_snapshot: [{ id: 'b1', type: 'chart', payload: {} }],
        },
      ],
    })

    const result = await buildReportsProposal(
      REPORT_SECTION_BIND_TOOL,
      { ...base, report: 'RPT-0007', section: 'Results', record: 'EXP-0012' },
      ctx,
    )

    if (!result.ok) throw new Error(result.message)
    expect(result.proposal.action).toEqual({
      kind: 'report.section_bind',
      workspaceId: 'ws',
      reportId: 'r1',
      sectionId: 's2',
      revisionId: 'v1',
      source: {
        blockId: 'b1',
        recordId: 'e1',
        recordIdentifier: 'EXP-0012',
        revisionVersion: 2,
      },
    })
  })

  const experiment = {
    id: 'e1',
    identifier: 'EXP-0012',
    title: 'Loads',
    kind: 'experiment',
    metadata_version: 1,
  }

  it('drafts a report from the experiments named', async () => {
    const result = await buildReportsProposal(
      REPORT_DRAFT_TOOL,
      { ...base, report: 'Loads compared', experiments: ['EXP-0012'] },
      context({ records: [experiment], revisions: [{ record_id: 'e1' }] }),
    )

    if (!result.ok) throw new Error(result.message)
    expect(result.proposal.action).toEqual({
      kind: 'report.draft',
      workspaceId: 'ws',
      title: 'Loads compared',
      subtitle: null,
      projectId: null,
      recordIds: ['e1'],
    })
  })

  it('says which experiments have nothing submitted to show', async () => {
    const result = await buildReportsProposal(
      REPORT_DRAFT_TOOL,
      { ...base, report: 'Loads compared', experiments: ['EXP-0012'] },
      context({ records: [experiment], revisions: [] }),
    )

    expect(result).toMatchObject({
      ok: false,
      message: expect.stringContaining('EXP-0012'),
    })
  })

  it('adds a comparison, and never writes over another kind of section', async () => {
    const tables = {
      report_definitions: [report],
      report_sections: [{ ...sections[0], source_type: 'free_text' }],
      records: [experiment],
      revisions: [{ record_id: 'e1' }],
    }

    const args = { ...base, report: 'RPT-0007', experiments: ['EXP-0012'] }

    const added = await buildReportsProposal(
      REPORT_SECTION_COMPARE_TOOL,
      args,
      context(tables),
    )

    if (!added.ok) throw new Error(added.message)
    expect(added.proposal.action).toEqual({
      kind: 'report.section_compare',
      workspaceId: 'ws',
      reportId: 'r1',
      sectionId: null,
      recordIds: ['e1'],
    })

    const refused = await buildReportsProposal(
      REPORT_SECTION_COMPARE_TOOL,
      { ...args, section: 'Method' },
      context(tables),
    )

    expect(refused.ok).toBe(false)
  })

  it('schedules a report for named people in the person’s time zone', async () => {
    const ctx = context(
      {},
      {
        workspace_members_list: [
          { user_id: 'u1', name: 'Ada Lovelace' },
          { user_id: 'u2', name: 'Grace Hopper' },
        ],
      },
    )

    const result = await buildReportsProposal(
      REPORT_SCHEDULE_SAVE_TOOL,
      {
        ...base,
        schedule: 'Weekly spend',
        report: 'spend',
        period: 'previous_week',
        frequency: 'weekly',
        weekday: 'Friday',
        recipients: ['Ada'],
      },
      ctx,
    )

    if (!result.ok) throw new Error(result.message)
    expect(result.proposal.action).toMatchObject({
      kind: 'report.schedule_save',
      id: null,
      weekday: 5,
      sendHour: 8,
      timeZone: 'Europe/London',
      recipientUserIds: ['u1'],
    })
  })

  it('does not pause a schedule that is already paused', async () => {
    const result = await buildReportsProposal(
      REPORT_SCHEDULE_ACTIVE_TOOL,
      { ...base, schedule: 'Weekly spend', active: false },
      context({
        scheduled_reports: [
          {
            id: 'sr1',
            name: 'Weekly spend',
            active: false,
            frequency: 'weekly',
          },
        ],
      }),
    )

    expect(result.ok).toBe(false)
  })
})

describe('pressing a report card', () => {
  it('opens the report it made', async () => {
    const { client } = recorder({ id: 'r1', record_id: 'rec1' })

    const result = await runReportsAction(client, {
      kind: 'report.create',
      workspaceId: 'ws',
      title: 'New',
      subtitle: null,
      projectId: null,
    })

    expect(result).toEqual({ openHref: '/reports/rec1' })
  })
})
