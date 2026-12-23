import { describe, expect, it, vi } from 'vitest'

import { buildPluginPackage } from './package'
import { invokeExtension, runExtensionHook } from './runtime.server'
import type { ExtensionRuntimeDeps } from './runtime.server'
import {
  localPython,
  pythonAvailable,
  readExample,
} from './testing/local-python'

const NAME = 'lab-places'
const record = { id: 'r1', kind: 'experiment', identifier: 'EXP-1', title: 'T' }

function setup(onlyKinds?: string[]) {
  const files = readExample(NAME)
  const built = buildPluginPackage(files).manifest

  const manifest = onlyKinds
    ? {
        ...built,
        contributions: {
          ...built.contributions,
          'record-actions': (built.contributions['record-actions'] ?? []).map(
            (item) => ({ ...item, kinds: onlyKinds }),
          ),
        },
      }
    : built

  const audit = vi.fn(async () => undefined)

  const deps: ExtensionRuntimeDeps = {
    loadInstall: async () => ({
      id: 'e1',
      key: NAME,
      name: NAME,
      status: 'enabled',
      manifest,
      disabledPoints: [],
    }),
    loadPackage: async () => files,
    executePython: localPython,
    audit,
    now: () => 0,
    loadRecord: async (_workspace, _actor, id) =>
      id === 'r1'
        ? {
            id,
            identifier: 'EXP-1',
            kind: 'experiment',
            title: 'T',
            status: 'draft',
            tags: [],
            properties: {},
            custom_fields: {},
            project_id: null,
          }
        : null,
  }

  return {
    deps,
    audit,
    base: { workspaceId: 'w', actorUserId: 'u', extensionKey: NAME },
  }
}

describe.skipIf(!pythonAvailable)('plugin place actions', () => {
  it('runs a record action and audits it', async () => {
    const { deps, audit, base } = setup()

    const out = await runExtensionHook(
      {
        ...base,
        kind: 'place-action',
        point: 'record-actions',
        itemId: 'export-json',
        context: { record },
      },
      deps,
    )

    expect(out.kind === 'action' && out.download?.filename).toBe('EXP-1.json')
    expect(audit).toHaveBeenCalledOnce()
  })

  it('refuses a record kind the action did not declare', async () => {
    const { deps, base } = setup(['project'])

    await expect(
      runExtensionHook(
        {
          ...base,
          kind: 'place-action',
          point: 'record-actions',
          itemId: 'summarise',
          context: { record },
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'bad_input' })
  })

  it('lets only a slash command insert text', async () => {
    const { deps, base } = setup()

    const out = await runExtensionHook(
      {
        ...base,
        kind: 'place-action',
        point: 'slash-commands',
        itemId: 'record-line',
        context: { record },
      },
      deps,
    )

    expect(out.kind === 'action' && out.insert).toBe('EXP-1 · T')
  })

  it('runs a record action from the assistant, API or a pipeline', async () => {
    const { deps, base } = setup()

    const out = await invokeExtension(
      {
        workspaceId: base.workspaceId,
        actorUserId: base.actorUserId,
        extensionKey: NAME,
        itemId: 'export-json',
        input: { record_id: 'r1' },
      },
      deps,
    )

    expect(out.output.filename).toBe('EXP-1.json')
    await expect(
      invokeExtension(
        {
          workspaceId: base.workspaceId,
          actorUserId: base.actorUserId,
          extensionKey: NAME,
          itemId: 'export-json',
          input: { record_id: 'nope' },
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'bad_input' })
  })
})
