import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createClientOrganisation,
  fetchClientPortalPreview,
  fetchShareableRecords,
  shareRecordWithClient,
  unsharedRecords,
  validClientName,
} from './client-sharing'
import { createDataClient } from './data-client'
import type { DataClient } from './data-client'
import { resetWorkflowWords, setWorkflowWords } from './workflow-words'

/**
 * The real client with the members a test drives replaced, so each test shows
 * exactly which transport calls it exercises.
 */
function stub<Overrides extends object>(overrides: Overrides): DataClient {
  return Object.assign(createDataClient(), overrides)
}

describe('validClientName', () => {
  it('trims and refuses empty or over-long names', () => {
    expect(validClientName('  Acme  ')).toBe('Acme')
    expect(validClientName('   ')).toBeNull()
    expect(validClientName('x'.repeat(201))).toBeNull()
  })
})

describe('createClientOrganisation', () => {
  it('inserts the trimmed name and lets the database assign the code', async () => {
    const insert = vi.fn(async () => [
      { id: 'c1', code: 'CL-004', name: 'Acme' },
    ])

    const created = await createClientOrganisation(stub({ insert }), {
      workspaceId: 'ws-1',
      name: ' Acme ',
    })

    expect(insert).toHaveBeenCalledWith('clients', {
      workspace_id: 'ws-1',
      name: 'Acme',
    })
    expect(created.code).toBe('CL-004')
  })

  it('refuses an empty name before any request', async () => {
    const insert = vi.fn()
    await expect(
      createClientOrganisation(stub({ insert }), {
        workspaceId: 'ws-1',
        name: ' ',
      }),
    ).rejects.toThrow(/client name/)
    expect(insert).not.toHaveBeenCalled()
  })
})

afterEach(() => resetWorkflowWords())

describe('sharing', () => {
  it('asks for the client’s own projects and keeps only finished records', async () => {
    const rows = [
      {
        id: 'a',
        identifier: 'EXP-1',
        title: 'A',
        kind: 'experiment',
        status: 'at_bench',
      },
      {
        id: 'b',
        identifier: 'EXP-2',
        title: 'B',
        kind: 'experiment',
        status: 'in_progress',
      },
      {
        id: 'c',
        identifier: 'EXP-3',
        title: 'C',
        kind: 'experiment',
        status: 'banked',
      },
    ]

    const list = vi.fn<
      (resource: string, query?: string) => Promise<typeof rows>
    >(async () => rows)

    setWorkflowWords([
      {
        kind: 'experiment',
        record_workflow_statuses: [
          {
            key: 'at_bench',
            label: 'At the bench',
            category: 'active',
            position: 0,
          },
          { key: 'banked', label: 'Banked', category: 'done', position: 1 },
        ],
      },
    ])

    const found = await fetchShareableRecords(
      stub({ list }),
      'ws-1',
      'client-1',
    )

    const query = String(list.mock.calls[0]?.[1])
    expect(query).toContain('projects!inner(client_id)')
    expect(query).toContain('projects.client_id=eq.client-1')
    expect(found.map((r) => r.id)).toEqual(['c'])
  })

  it('offers a built-in approved record when the lab has no workflow of its own', async () => {
    resetWorkflowWords()

    const found = await fetchShareableRecords(
      stub({
        list: async () => [
          {
            id: 'a',
            identifier: 'EXP-1',
            title: 'A',
            kind: 'experiment',
            status: 'approved',
          },
          {
            id: 'b',
            identifier: 'EXP-2',
            title: 'B',
            kind: 'experiment',
            status: 'completed',
          },
        ],
      }),
      'ws-1',
      'client-1',
    )

    expect(found.map((r) => r.id)).toEqual(['a'])
  })

  it('offers only records not yet shared with the client', () => {
    const records = [
      {
        id: 'a',
        identifier: 'EXP-1',
        title: 'A',
        kind: 'experiment',
        status: 'approved',
      },
      {
        id: 'b',
        identifier: 'EXP-2',
        title: 'B',
        kind: 'experiment',
        status: 'approved',
      },
    ]

    const shares = [
      { id: 's', clientId: 'c', recordId: 'a', sharedAt: '2026-10-19' },
    ]

    expect(unsharedRecords(records, shares).map((r) => r.id)).toEqual(['b'])
  })

  it('shares through the database function', async () => {
    const rpc = vi.fn(async () => ({}))
    await shareRecordWithClient(stub({ rpc }), {
      clientId: 'c1',
      recordId: 'r1',
    })
    expect(rpc).toHaveBeenCalledWith('share_record_with_client', {
      p_client_id: 'c1',
      p_record_id: 'r1',
    })
  })
})

describe('fetchClientPortalPreview', () => {
  it('maps the preview rows to the portal shapes', async () => {
    const rpc = vi.fn(async (name: string) =>
      name === 'client_portal_preview_projects'
        ? [
            {
              project_id: 'p1',
              display_id: 'PRJ-1',
              title: 'Open book',
              stage: null,
              status: 'active',
              modality: null,
              lead_name: 'Ada',
              last_update: null,
              client_name: 'Acme',
              client_code: 'CL-001',
            },
          ]
        : [
            {
              record_id: 'r1',
              identifier: 'EXP-1',
              title: 'Run',
              kind: 'experiment',
              status: 'approved',
              project_id: 'p1',
              shared_at: '2026-10-19T09:00:00Z',
              approved_at: null,
              approved_by_name: null,
            },
          ],
    )

    const preview = await fetchClientPortalPreview(stub({ rpc }), 'c1')
    expect(preview.projects[0]?.clientCode).toBe('CL-001')
    expect(preview.records[0]?.recordId).toBe('r1')
    expect(rpc).toHaveBeenCalledWith('client_portal_preview_records', {
      p_client_id: 'c1',
    })
  })
})
