import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { Toaster } from '#/components/ui/sonner'
import type { DataClient } from '#/lib/data-client'

import { DataCheckPanel } from './data-check-panel'

const FIELD = '11111111-1111-4111-8111-111111111111'

const report = (open: number) => ({
  findings: open
    ? [
        {
          key: `unit_in_name:${FIELD}`,
          check: 'unit_in_name',
          subject_kind: 'model_field',
          subject_id: FIELD,
          model_key: 'sample',
          model_ref: 'sample',
          model_name: 'Sample',
          field_name: 'ic50_nm',
          field_label: 'IC50 (nM)',
          message: 'm',
          suggestion: 'nM',
          known_unit: true,
          draft_version: null,
          goes_to_draft: false,
          field_type: 'decimal',
          dismissed: false,
        },
      ]
    : [],
  open,
  in_draft: 0,
  dismissed: 0,
  summary: {
    fields_checked: 4,
    numbers: 1,
    numbers_with_unit: 0,
    described: 0,
  },
})

function fakeClient() {
  let fixed = false

  const calls: string[] = []

  // SAFETY: the panel only calls list-free rpc reads and writes on this client.
  const client = {
    list: async () => [],
    count: async () => 0,
    insert: async () => ({}),
    patch: async () => [],
    remove: async () => [],
    rpc: async (name: string) => {
      calls.push(name)

      if (name === 'apply_data_check_fix') {
        fixed = true

        return {
          id: '22222222-2222-4222-8222-222222222222',
          check_key: 'unit_in_name',
          subject_id: FIELD,
          before: {},
          after: { unit: { symbol: 'nM' } },
          model_version: null,
          undone_at: null,
        }
      }

      return report(fixed ? 0 : 1)
    },
  } as DataClient

  return { client, calls }
}

afterEach(cleanup)

describe('DataCheckPanel', () => {
  it('lists a finding and fixes it in one click', async () => {
    const { client, calls } = fakeClient()

    render(
      <QueryClientProvider client={new QueryClient()}>
        <Toaster />
        <DataCheckPanel workspaceId="w" canManage client={client} />
      </QueryClientProvider>,
    )

    expect(await screen.findByText('IC50 (nM)')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /set unit/i }))
    await waitFor(() => expect(calls).toContain('apply_data_check_fix'))
    await waitFor(() => expect(screen.queryByText('IC50 (nM)')).toBeNull())
  })
})
