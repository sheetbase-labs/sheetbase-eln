import { describe, expect, it } from 'vitest'
import type { core } from 'zod'

import { createDataClient } from '#/lib/data-client'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'

import { buildElnImportProposal, isElnImportProposalTool } from './cards.server'

const PROJECT = { id: 'p1', key: 'PRJ-0001', title: 'Move-in' }
const FILE = { id: 'f1', identifier: 'FIL-0042', title: 'export.eln' }

const urlOf = (input: Parameters<typeof fetch>[0]): URL =>
  input instanceof Request ? new URL(input.url) : new URL(input, 'http://x')

function context(tables: Record<string, core.util.JSONType[]>): LabToolContext {
  const fetchFixture: typeof fetch = async (input) =>
    Response.json(tables[urlOf(input).pathname.split('/').at(-1) ?? ''] ?? [])

  return {
    client: createDataClient(fetchFixture),
    workspaceId: 'ws',
    userId: 'me',
    timeZone: 'Europe/London',
    now: new Date('2026-12-08T10:00:00Z'),
  }
}

const args = {
  title: 'Import notebooks',
  summary: 'Bring the lab’s notebooks in.',
  project: 'PRJ-0001',
  file: 'FIL-0042',
}

describe('the ELN import card', () => {
  it('knows its tool', () => {
    expect(isElnImportProposalTool('sheetbase.eln.import')).toBe(true)
    expect(isElnImportProposalTool('sheetbase.other')).toBe(false)
  })

  it('names the project and the archive and says what is left behind', async () => {
    const outcome = await buildElnImportProposal(
      'sheetbase.eln.import',
      args,
      context({ projects: [PROJECT], records: [FILE] }),
    )

    expect(outcome.ok).toBe(true)

    if (!outcome.ok) return

    expect(outcome.proposal.action).toEqual({
      kind: 'eln.import',
      projectId: 'p1',
      fileRecordId: 'f1',
    })
    expect(outcome.proposal.changes.map((c) => c.after).join(' ')).toContain(
      'Signatures and audit history',
    )
  })

  it('asks for the upload when no file matches', async () => {
    const outcome = await buildElnImportProposal(
      'sheetbase.eln.import',
      args,
      context({ projects: [PROJECT], records: [] }),
    )

    expect(outcome).toMatchObject({ ok: false })
    expect(outcome.ok ? '' : outcome.message).toContain('upload')
  })

  it('says when the project is unknown', async () => {
    const outcome = await buildElnImportProposal(
      'sheetbase.eln.import',
      args,
      context({ projects: [], records: [FILE] }),
    )

    expect(outcome).toMatchObject({
      ok: false,
      message: 'No project matches "PRJ-0001".',
    })
  })
})
