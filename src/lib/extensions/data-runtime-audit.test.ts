import { describe, expect, it, vi } from 'vitest'

import { withItem } from './data-runtime.server'
import type { ExtensionRuntimeDeps } from './runtime.server'

const manifest = {
  id: 'acme.chemistry',
  name: 'Chemistry',
  version: '1.0.0',
  source: 'https://extensions.example.com/chemistry.tgz',
  capabilities: [],
  scopes: ['schema:read'],
  contributions: {
    'search-providers': [
      {
        id: 'structures',
        title: 'Structure search',
        description: 'Find records by their structure',
        types: ['record'],
        runner: { kind: 'python', entry: 'main:search' },
      },
    ],
    checks: [
      {
        id: 'valence',
        title: 'Valence',
        description: 'Every atom has a possible valence',
        inputs: [
          { name: 'charge', label: 'Charge', type: 'number', required: true },
        ],
        runner: { kind: 'python', entry: 'main:check' },
      },
    ],
  },
}

const caller = {
  workspaceId: 'w',
  actorUserId: 'u',
  extensionKey: 'chemistry',
}

function setUp() {
  const audit = vi.fn(async () => undefined)

  const deps = {
    loadInstall: async () => ({
      id: 'ext-1',
      key: 'chemistry',
      status: 'enabled',
      manifest,
    }),
    now: () => 0,
    audit,
  }

  // SAFETY: withItem reads the install, the clock and the audit writer only.
  return { audit, deps: deps as typeof deps & ExtensionRuntimeDeps }
}

describe('what a plugin run leaves in the audit trail', () => {
  it('leaves a search out, whether it works or fails', async () => {
    const { audit, deps } = setUp()

    await withItem(
      deps,
      caller,
      'search-providers',
      'structures',
      async () => [],
    )
    await expect(
      withItem(deps, caller, 'search-providers', 'structures', async () => {
        throw new Error('no runner')
      }),
    ).rejects.toThrow('no runner')

    expect(audit).not.toHaveBeenCalled()
  })

  it('keeps every other run', async () => {
    const { audit, deps } = setUp()

    await withItem(deps, caller, 'checks', 'valence', async () => [])

    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          change: 'invoked',
          point: 'checks',
        }),
      }),
    )
  })
})
