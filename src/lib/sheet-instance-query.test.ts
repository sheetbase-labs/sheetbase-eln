import { QueryClient } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'

import { dropSharedReads } from './data-client'
import { sheetInstanceFromWire } from './sheet-instance-data'
import { sheetInstanceQuery } from './sheet-instance-query'

const transport = vi.hoisted(() => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)

  return fetch
})

const ID = '20000000-0000-4000-8000-000000000001'

const row = (revision: number) => ({
  id: ID,
  workspace_id: '20000000-0000-4000-8000-000000000002',
  project_id: null,
  notebook_record_id: null,
  source_definition_version_id: null,
  name: 'Sheet',
  description: null,
  lifecycle: 'active',
  revision,
  state: {
    bindings: [],
    localFields: [],
    localValues: {},
    calculationOverrides: {},
    presentation: {
      columnOrder: [],
      hiddenColumnIds: [],
      columnWidths: {},
      frozenColumnCount: 0,
      density: 'standard',
      filters: [],
      sorts: [],
    },
    provenance: { createdFrom: 'ad_hoc' },
  },
  duplicated_from_instance_id: null,
  created_at: '2026-08-16T12:00:00.000Z',
  updated_at: '2026-08-16T12:00:00.000Z',
  created_by_user_id: 'u1',
  updated_by_user_id: 'u1',
})

beforeEach(() => dropSharedReads())

it('keeps the newer sheet when a read that started before a save answers late', async () => {
  let answer: (response: Response) => void = () => {}

  transport.mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  )

  const client = new QueryClient()
  const query = sheetInstanceQuery(ID)
  const late = client.fetchQuery(query)
  await vi.waitFor(() => expect(transport).toHaveBeenCalled())
  client.setQueryData(query.queryKey, sheetInstanceFromWire(row(2)))
  answer(Response.json([row(1)]))

  expect((await late)?.revision).toBe(2)
  expect(client.getQueryData(query.queryKey)?.revision).toBe(2)
})
