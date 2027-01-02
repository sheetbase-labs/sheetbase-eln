import { describe, expect, it } from 'vitest'

import { createDataClient } from '#/lib/data-client'

import { buildBackgroundTaskProposal } from './cards.server'
import { BACKGROUND_TASK_START_TOOL } from './operations'

const record = (identifier: string, lockedAt: string | null) => ({
  id: `id-${identifier}`,
  identifier,
  kind: 'experiment',
  metadata_version: 2,
  locked_at: lockedAt,
})

const propose = (kind: string, records: ReturnType<typeof record>[]) =>
  buildBackgroundTaskProposal(
    BACKGROUND_TASK_START_TOOL,
    {
      title: 'T',
      summary: 'S',
      kind,
      records: records.map((row) => row.identifier),
      location: 'Freezer 1',
    },
    {
      client: createDataClient(async () => Response.json(records)),
      workspaceId: 'ws',
      userId: 'me',
      timeZone: 'Europe/London',
    },
  )

const open = record('EXP-1', null)
const signed = record('EXP-2', '2026-12-01T00:00:00Z')

describe('the background change card', () => {
  it('leaves signed records out of an archive and names them', async () => {
    const result = await propose('archive', [open, signed])

    if (!result.ok) throw new Error(result.message)
    expect(result.proposal.target).toBe('1 experiment')
    expect(result.proposal.changes).toContainEqual({
      label: 'Signed, left as is',
      before: null,
      after: 'EXP-2',
    })
    expect(result.proposal.action).toMatchObject({
      items: [{ id: 'id-EXP-1', version: 2 }],
    })
  })

  it('offers no card when every record is signed', async () => {
    expect(await propose('archive', [signed])).toEqual({
      ok: false,
      message: "Those records are signed, so they can't be archived.",
    })
  })

  it('says nothing about signing for another change', async () => {
    const result = await propose('move_location', [open, signed])

    if (!result.ok) throw new Error(result.message)
    expect(result.proposal.target).toBe('2 experiments')
  })
})
