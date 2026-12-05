import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createDataClient } from './data-client'
import type { DataClient } from './data-client'
import {
  saveExperimentAsTemplate,
  templateConfigurationFromBlocks,
  templateKeyFromName,
} from './experiment-to-template'
import { notebookTemplateConfigurationSchema } from './notebook-template'
import type { JsonObject } from './workspace-admin'

const WS = '00000000-0000-4000-8000-0000000000ff'

let counter = 0

const newId = () => {
  counter += 1

  return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`
}

const INSTANCE = '00000000-0000-4000-8000-0000000000aa'
const ADHOC = '00000000-0000-4000-8000-0000000000bb'
const DEFINITION = '00000000-0000-4000-8000-0000000000cc'

describe('templateConfigurationFromBlocks with parts', () => {
  it('carries the parts and tags each placement with its part', () => {
    counter = 0

    const draft = templateConfigurationFromBlocks(
      [
        { type: 'rich_text', payload: {}, order: 1, partId: 'p1' },
        { type: 'rich_text', payload: {}, order: 2, partId: 'p2' },
      ],
      new Map(),
      newId,
      [
        { id: 'p1', title: 'Seed', dayOffset: 0 },
        { id: 'p2', title: 'Dose', dayOffset: 2 },
      ],
    )

    const config = draft.configuration
    expect(config.parts?.map((part) => [part.title, part.dayOffset])).toEqual([
      ['Seed', 0],
      ['Dose', 2],
    ])
    expect(config.placements.map((p) => 'partId' in p && p.partId)).toEqual(
      config.parts?.map((part) => part.id),
    )
    expect(notebookTemplateConfigurationSchema.safeParse(config).success).toBe(
      true,
    )
  })

  it('refuses a placement in a part the template does not have', () => {
    const result = notebookTemplateConfigurationSchema.safeParse({
      formatVersion: 1,
      parameters: [],
      parts: [],
      placements: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          kind: 'narrative',
          order: 1,
          blockType: 'rich_text',
          payload: {},
          partId: '00000000-0000-4000-8000-000000000002',
        },
      ],
    })

    expect(result.success).toBe(false)
  })
})

describe('templateConfigurationFromBlocks', () => {
  it('keeps the method, unchecks checklists and drops results', () => {
    counter = 0

    const draft = templateConfigurationFromBlocks(
      [
        { type: 'rich_text', payload: { doc: 'a' }, order: 1 },
        {
          type: 'checklist',
          payload: { items: [{ id: 'x', text: 'Spin', checked: true }] },
          order: 2,
        },
        { type: 'chart', payload: {}, order: 3 },
        { type: 'chart', payload: {}, order: 4 },
        { type: 'file', payload: {}, order: 5 },
        { type: 'sheet', payload: { instanceId: INSTANCE }, order: 6 },
        { type: 'sheet', payload: { instanceId: ADHOC }, order: 7 },
      ],
      new Map([[INSTANCE, DEFINITION]]),
      newId,
    )

    expect(draft.configuration.placements.map((p) => p.kind)).toEqual([
      'narrative',
      'narrative',
      'sheet',
    ])
    const checklist = draft.configuration.placements[1]
    expect(checklist).toMatchObject({
      payload: { items: [{ id: 'x', text: 'Spin', checked: false }] },
    })
    expect(draft.configuration.placements[2]).toMatchObject({
      definitionVersionId: DEFINITION,
      order: 3,
    })
    expect(draft.leftOut).toEqual([
      '2 charts',
      '1 file',
      '1 sheet not made from a sheet definition',
    ])

    expect(() =>
      notebookTemplateConfigurationSchema.parse(draft.configuration),
    ).not.toThrow()
  })

  it('orders by the notebook order, renumbering placements from one', () => {
    counter = 0

    const draft = templateConfigurationFromBlocks(
      [
        { type: 'callout', payload: { text: 'b' }, order: 9 },
        { type: 'rich_text', payload: { doc: 'a' }, order: 2 },
      ],
      new Map(),
      newId,
    )

    expect(draft.configuration.placements.map((p) => p.order)).toEqual([1, 2])
    expect(draft.configuration.placements[0]).toMatchObject({
      blockType: 'rich_text',
    })
    expect(draft.leftOut).toEqual([])
  })
})

describe('templateKeyFromName', () => {
  it('makes a key the server accepts', () => {
    const pattern = /^[a-z][a-z0-9_]{0,59}$/

    for (const name of [
      'Harvest clarification',
      '2-step purification!',
      '   ',
      'A'.repeat(100),
    ]) {
      expect(templateKeyFromName(name)).toMatch(pattern)
    }

    expect(templateKeyFromName('Harvest clarification')).toBe(
      'harvest_clarification',
    )
    expect(templateKeyFromName('2-step purification!')).toBe(
      't_2_step_purification',
    )
  })
})

function sheetInstanceWire(
  id: string,
  sourceDefinitionVersionId: string | null,
) {
  return {
    id,
    workspace_id: WS,
    project_id: null,
    notebook_record_id: null,
    source_definition_version_id: sourceDefinitionVersionId,
    name: `Sheet ${id.slice(-2)}`,
    description: null,
    lifecycle: 'active',
    revision: 1,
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
      provenance: { createdFrom: 'definition_version' },
    },
    duplicated_from_instance_id: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    created_by_user_id: null,
    updated_by_user_id: null,
  }
}

function templateWire() {
  return {
    id: '00000000-0000-4000-8000-0000000000ee',
    workspace_id: WS,
    key: 'k',
    name: 'Template',
    description: null,
    display_id: null,
    lifecycle: 'active',
    revision: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    created_by_user_id: null,
    updated_by_user_id: null,
  }
}

function versionWire(configuration: JsonObject) {
  return {
    id: '00000000-0000-4000-8000-0000000000ab',
    template_id: '00000000-0000-4000-8000-0000000000ee',
    version: 1,
    lifecycle: 'draft',
    configuration_format_version: 1,
    configuration,
    revision: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    created_by_user_id: null,
    updated_by_user_id: null,
    published_at: null,
    published_by_user_id: null,
    reason: null,
    signed_by_user_id: null,
    signed_meaning: null,
    signed_at: null,
    retired_at: null,
    retired_by_user_id: null,
  }
}

describe('saveExperimentAsTemplate', () => {
  it('reads each Sheet once, all at the same time', async () => {
    const OTHER = '00000000-0000-4000-8000-0000000000dd'

    const sheetBlock = (instanceId: string, order: number) => ({
      id: `block-${order}`,
      record_id: 'exp',
      type: 'sheet',
      payload: { instanceId },
      payload_schema_version: 1,
      order,
      version: 1,
    })

    const blocks = [
      sheetBlock(INSTANCE, 1),
      sheetBlock(OTHER, 2),
      sheetBlock(INSTANCE, 3),
    ]

    const instances = [
      sheetInstanceWire(INSTANCE, DEFINITION),
      sheetInstanceWire(OTHER, null),
    ]

    const readIds: string[] = []
    let inFlight = 0
    let peak = 0
    let created: JsonObject | undefined

    // SAFETY: the fake supplies the methods saveExperimentAsTemplate reads, and the base client supplies the rest.
    const client = {
      ...createDataClient(),
      list: async (resource: string, query = '') => {
        if (resource === 'blocks') return blocks

        if (resource === 'experiment_parts') return []

        if (resource !== 'sheet_instances') return []

        const id = decodeURIComponent(/id=eq\.([^&]+)/.exec(query)?.[1] ?? '')

        readIds.push(id)
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 5))
        inFlight -= 1

        return instances.filter((instance) => instance.id === id)
      },
      rpc: async (name: string, args: JsonObject) => {
        if (name !== 'create_notebook_template')
          throw new Error(`Unexpected rpc ${name}.`)

        created = args

        const configuration = z
          .record(z.string(), z.json())
          .parse(args.p_configuration)

        return {
          template: templateWire(),
          version: versionWire(configuration),
        }
      },
    } as DataClient

    const result = await saveExperimentAsTemplate(client, {
      workspaceId: WS,
      experimentId: 'exp',
      key: 'k',
      name: 'Template',
    })

    expect(readIds).toEqual([INSTANCE, OTHER])
    expect(peak).toBe(2)

    const configuration = notebookTemplateConfigurationSchema.parse(
      created?.p_configuration,
    )

    expect(
      configuration.placements.filter((p) => p.kind === 'sheet'),
    ).toHaveLength(2)
    expect(result.leftOut).toEqual(['1 sheet not made from a sheet definition'])
  })
})
