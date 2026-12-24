import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import {
  LINK_RULE_SET_TOOL,
  MODEL_ADD_SUBTYPE_TOOL,
  MODEL_VERSION_PUBLISH_TOOL,
  MODELS_READ_TOOL,
  OPTION_ADD_TOOL,
  RULE_ADD_TOOL,
  SCHEMA_PROPOSE_TOOL_NAMES,
  SCHEMA_READ_TOOL_NAMES,
  SHEET_DEFINITION_RETIRE_TOOL,
  TEMPLATE_ADD_SHEET_COLUMN_TOOL,
  TEMPLATE_SET_SHEET_COLUMN_LIST_TOOL,
  TEMPLATE_CREATE_TOOL,
  TEMPLATE_UPDATE_TOOL,
  isSchemaAction,
  keyFromName,
} from './assistant-schema'
import type { SchemaAction } from './assistant-schema'
import { runSchemaAction } from './assistant-schema-run'
import {
  buildSchemaProposal,
  isSchemaProposalTool,
  runSchemaReadTool,
  schemaProposalDefs,
} from './assistant-schema.server'
import {
  ASSISTANT_PROPOSE_TOOL_NAMES,
  ASSISTANT_READ_TOOL_NAMES,
} from './agent-tool-catalogue'
import type { LabToolContext } from './assistant-lab-tools.server'
import { createDataClient } from './data-client'
import { pipelineJsonObjectSchema } from './pipelines/types'

const REAGENT = {
  id: '11111111-1111-4111-8111-111111111111',
  key: 'reagent',
  name: 'Reagent',
  identifier_prefix: 'RGT',
  parent_key: null,
  lifecycle: 'active',
  is_registry: false,
}

const CELL_LINE = {
  ...REAGENT,
  id: '22222222-2222-4222-8222-222222222222',
  key: 'cell_line',
  name: 'Cell line',
  identifier_prefix: 'CL',
}

const STATE = {
  id: '33333333-3333-4333-8333-333333333333',
  field_name: 'state',
  label: 'State',
  logical_type: 'category',
  lifecycle: 'active',
}

const PASSAGE = {
  ...STATE,
  id: '44444444-4444-4444-8444-444444444444',
  field_name: 'passage',
  label: 'Passage',
  logical_type: 'integer',
}

function context(
  tables: Partial<Record<string, (query: string) => unknown[]>>,
) {
  const client = Object.assign(createDataClient(), {
    list: (resource: string, query: string) =>
      Promise.resolve(tables[resource]?.(query) ?? []),
    rpc: () => Promise.resolve({}),
  })

  return {
    client,
    workspaceId: 'ws',
    userId: 'u',
    timeZone: 'UTC',
  } satisfies LabToolContext
}

const models = (query: string) =>
  [REAGENT, CELL_LINE].filter(
    (m) =>
      query.includes(`*${m.key.split('_')[0]}`) ||
      query.includes(`*${m.name.split(' ')[0]}`) ||
      query.includes(`key=eq.${m.key}`),
  )

const base = { title: 'Change it', summary: 'As asked' }

describe('record type, sheet definition and template assistant tools', () => {
  it('lists every tool with the agent catalogue and the model', () => {
    for (const name of SCHEMA_PROPOSE_TOOL_NAMES) {
      expect(ASSISTANT_PROPOSE_TOOL_NAMES).toContain(name)
      expect(isSchemaProposalTool(name)).toBe(true)
    }

    for (const name of SCHEMA_READ_TOOL_NAMES)
      expect(ASSISTANT_READ_TOOL_NAMES).toContain(name)
    expect(schemaProposalDefs()).toHaveLength(SCHEMA_PROPOSE_TOOL_NAMES.length)
  })

  it('makes a key from a name', () => {
    expect(keyFromName('Cell line')).toBe('cell_line')
    expect(keyFromName('2D culture')).toBe('x_2d_culture')
  })

  it('proposes a kind of a record type under its parent', async () => {
    const built = await buildSchemaProposal(
      MODEL_ADD_SUBTYPE_TOOL,
      { ...base, name: 'Antibody', prefix: 'AB', parent: 'Reagent' },
      context({
        record_models: (q) => (q.includes('key=eq.antibody') ? [] : models(q)),
      }),
    )

    expect(built.ok).toBe(true)

    if (!built.ok) return
    expect(built.proposal.action).toEqual({
      kind: 'schema.model_create',
      workspaceId: 'ws',
      parentKey: 'reagent',
      key: 'antibody',
      name: 'Antibody',
      prefix: 'AB',
      description: null,
    })
    expect(isSchemaAction(built.proposal.action ?? { kind: '' })).toBe(true)
  })

  it('refuses a choice on a field that has none', async () => {
    const built = await buildSchemaProposal(
      OPTION_ADD_TOOL,
      { ...base, model: 'Cell line', field: 'Passage', label: 'Frozen' },
      context({
        record_models: models,
        record_field_definitions: () => [PASSAGE],
      }),
    )

    expect(built).toEqual({
      ok: false,
      message: 'Passage is not a field with choices.',
    })
  })

  it('adds a choice at the end of the list', async () => {
    const built = await buildSchemaProposal(
      OPTION_ADD_TOOL,
      { ...base, model: 'Cell line', field: 'State', label: 'Thawed' },
      context({
        record_models: models,
        record_field_definitions: () => [STATE],
        model_field_options: () => [
          {
            id: 'o1',
            key: 'frozen',
            label: 'Frozen',
            display_order: 3,
            lifecycle: 'active',
          },
        ],
      }),
    )

    expect(built.ok && built.proposal.action).toEqual({
      kind: 'schema.option_add',
      fieldId: STATE.id,
      key: 'thawed',
      label: 'Thawed',
      order: 4,
    })
  })

  it('proposes a rule on the fields it names', async () => {
    const built = await buildSchemaProposal(
      RULE_ADD_TOOL,
      {
        ...base,
        model: 'Cell line',
        name: 'Passage under 30',
        fields: ['Passage'],
        condition: { field: 'passage', op: 'gt', value: 30 },
        effect: 'warn',
        message: 'Passage is over 30',
      },
      context({
        record_models: models,
        record_field_definitions: () => [PASSAGE],
      }),
    )

    expect(built.ok).toBe(true)

    if (!built.ok) return
    expect(built.proposal.action).toMatchObject({
      kind: 'schema.rule_add',
      modelKey: 'cell_line',
      fieldKeys: ['passage'],
      effect: 'warn',
    })
    expect(built.proposal.changes.map((c) => c.after)).toContain('Warns')
  })

  it('sets a link rule with its limits', async () => {
    const built = await buildSchemaProposal(
      LINK_RULE_SET_TOOL,
      {
        ...base,
        from: 'Cell line',
        to: 'Reagent',
        linkType: 'material',
        min: 1,
        max: 1,
      },
      context({ record_models: models }),
    )

    expect(built.ok && built.proposal.changes[1]).toEqual({
      label: 'How many',
      before: null,
      after: 'exactly 1',
    })
  })

  it('publishes only a draft version', async () => {
    const none = await buildSchemaProposal(
      MODEL_VERSION_PUBLISH_TOOL,
      { ...base, model: 'Cell line' },
      context({
        record_models: models,
        record_model_versions: () => [
          { id: 'v1', version: 1, lifecycle: 'published', revision: 1 },
        ],
      }),
    )

    expect(none).toEqual({
      ok: false,
      message: 'Cell line has no draft to publish.',
    })

    const draft = await buildSchemaProposal(
      MODEL_VERSION_PUBLISH_TOOL,
      { ...base, model: 'Cell line' },
      context({
        record_models: models,
        record_model_versions: () => [
          { id: 'v2', version: 2, lifecycle: 'draft', revision: 1 },
          { id: 'v1', version: 1, lifecycle: 'published', revision: 1 },
        ],
      }),
    )

    expect(draft.ok && draft.proposal.action).toEqual({
      kind: 'schema.model_version_publish',
      versionId: 'v2',
    })
  })

  it('proposes a column for a template section, and not for a template without a draft', async () => {
    const column = '00000000-0000-4000-8000-0000000000a1'
    const placement = '00000000-0000-4000-8000-0000000000b1'
    const pinned = '00000000-0000-4000-8000-0000000000c1'

    const sheet = {
      columns: [
        {
          id: column,
          field: {
            key: 'condition',
            label: 'Condition',
            fieldId: column,
            category: null,
            nullable: false,
            quantity: null,
            lifecycle: 'active',
            validation: {},
            cardinality: 'one',
            computation: { mode: 'stored' },
            description: null,
            logicalType: 'reference',
            defaultValue: null,
            relationship: {
              target: { kind: 'model', modelKey: 'material' },
              cardinality: 'one',
            },
          },
          source: { kind: 'declared' },
        },
      ],
      joins: [],
      actions: [],
      bindings: [],
      parameters: [],
      rowIdentity: { kind: 'local', columnIds: [column] },
      calculations: [],
      presentation: {
        sorts: [],
        density: 'standard',
        filters: [],
        columnOrder: [column],
        columnWidths: {},
        hiddenColumnIds: [],
        frozenColumnCount: 1,
      },
      formatVersion: 1,
      writeBackRules: [],
    }

    const template = {
      id: 't1',
      key: 'run',
      name: 'Run',
      lifecycle: 'active',
      revision: 1,
    }

    const tables = (lifecycle: string) => ({
      notebook_templates: () => [template],
      notebook_template_versions: (query: string) =>
        query.includes('configuration')
          ? [
              {
                id: 'v2',
                revision: 3,
                configuration: {
                  formatVersion: 1,
                  parameters: [],
                  placements: [
                    {
                      id: placement,
                      kind: 'sheet',
                      order: 1,
                      definitionVersionId: pinned,
                      parameterMappings: [],
                    },
                  ],
                },
              },
            ]
          : [{ id: 'v2', version: 2, lifecycle, revision: 3 }],
      sheet_definition_versions: () => [
        { id: pinned, definition_id: 'd1', configuration: sheet },
      ],
      sheet_definitions: () => [{ id: 'd1', name: 'Growth', revision: 4 }],
    })

    const input = {
      ...base,
      template: 'Run',
      section: 'Growth',
      name: 'Max ΔP',
      type: 'decimal',
      unit: 'bar',
    }

    const built = await buildSchemaProposal(
      TEMPLATE_ADD_SHEET_COLUMN_TOOL,
      input,
      context(tables('draft')),
    )

    expect(built.ok).toBe(true)

    const action = built.ok ? built.proposal.action : undefined

    expect(action).toMatchObject({
      kind: 'schema.template_add_sheet_column',
      templateId: 't1',
      target: {
        definitionId: 'd1',
        definitionRevision: 4,
        templateVersionId: 'v2',
        templateRevision: 3,
        placementId: placement,
      },
    })
    expect(
      action?.kind === 'schema.template_add_sheet_column' &&
        action.configuration.columns.map((c) => c.field.label),
    ).toEqual(['Condition', 'Max ΔP'])

    const none = await buildSchemaProposal(
      TEMPLATE_ADD_SHEET_COLUMN_TOOL,
      input,
      context(tables('published')),
    )

    expect(!none.ok && none.message).toContain('has no draft')

    const twice = await buildSchemaProposal(
      TEMPLATE_ADD_SHEET_COLUMN_TOOL,
      { ...input, name: 'condition' },
      context(tables('draft')),
    )

    expect(twice).toEqual({
      ok: false,
      message: 'A column with that name is already in the sheet.',
    })
  })

  it('points a choice column at a shared list, and adds one with a list', async () => {
    const column = '00000000-0000-4000-8000-0000000000a1'
    const placement = '00000000-0000-4000-8000-0000000000b1'
    const pinned = '00000000-0000-4000-8000-0000000000c1'
    const oldOption = '00000000-0000-4000-8000-0000000000d1'
    const term = '00000000-0000-4000-8000-0000000000d2'

    const ref = '00000000-0000-4000-8000-0000000000a2'

    const refColumn = {
      id: ref,
      field: {
        key: 'condition',
        label: 'Condition',
        fieldId: ref,
        category: null,
        nullable: false,
        quantity: null,
        lifecycle: 'active',
        validation: {},
        cardinality: 'one',
        computation: { mode: 'stored' },
        description: null,
        logicalType: 'reference',
        defaultValue: null,
        relationship: {
          target: { kind: 'model', modelKey: 'material' },
          cardinality: 'one',
        },
      },
      source: { kind: 'declared' },
    }

    const sheet = {
      columns: [
        refColumn,
        {
          id: column,
          field: {
            key: 'strain',
            label: 'Strain',
            fieldId: column,
            category: {
              kind: 'embedded',
              options: [
                {
                  id: oldOption,
                  key: 'old',
                  label: 'Old choice',
                  displayOrder: 1,
                  lifecycle: 'active',
                },
              ],
            },
            nullable: true,
            quantity: null,
            lifecycle: 'active',
            validation: {},
            cardinality: 'one',
            computation: { mode: 'stored' },
            description: null,
            logicalType: 'category',
            defaultValue: null,
            relationship: null,
          },
          source: { kind: 'declared' },
        },
      ],
      joins: [],
      actions: [],
      bindings: [],
      parameters: [],
      rowIdentity: { kind: 'local', columnIds: [ref] },
      calculations: [],
      presentation: {
        sorts: [],
        density: 'standard',
        filters: [],
        columnOrder: [ref, column],
        columnWidths: {},
        hiddenColumnIds: [],
        frozenColumnCount: 1,
      },
      formatVersion: 1,
      writeBackRules: [],
    }

    const ctx = context({
      notebook_templates: () => [
        { id: 't1', key: 'run', name: 'Run', lifecycle: 'active', revision: 1 },
      ],
      notebook_template_versions: (query: string) =>
        query.includes('configuration')
          ? [
              {
                id: 'v2',
                revision: 3,
                configuration: {
                  formatVersion: 1,
                  parameters: [],
                  placements: [
                    {
                      id: placement,
                      kind: 'sheet',
                      order: 1,
                      definitionVersionId: pinned,
                      parameterMappings: [],
                    },
                  ],
                },
              },
            ]
          : [{ id: 'v2', version: 2, lifecycle: 'draft', revision: 3 }],
      sheet_definition_versions: () => [
        { id: pinned, definition_id: 'd1', configuration: sheet },
      ],
      sheet_definitions: () => [{ id: 'd1', name: 'Growth', revision: 4 }],
    })

    ctx.client.rpc = () =>
      // SAFETY: the test answers with the wire shape the list reader checks.
      Promise.resolve<unknown>([
        {
          id: '00000000-0000-4000-8000-0000000000e1',
          key: 'strain',
          label: 'Strain',
          lifecycle: 'active',
          terms: [{ id: term, key: 'balb-c', label: 'BALB/c' }],
        },
      ]) as never

    const input = {
      ...base,
      template: 'Run',
      section: 'Growth',
      column: 'Strain',
      list: 'strain',
    }

    const built = await buildSchemaProposal(
      TEMPLATE_SET_SHEET_COLUMN_LIST_TOOL,
      input,
      ctx,
    )

    expect(built.ok).toBe(true)

    const action = built.ok ? built.proposal.action : undefined

    const options =
      action?.kind === 'schema.template_set_sheet_column_list'
        ? action.configuration.columns[1].field.category
        : null

    expect(
      options?.kind === 'embedded' &&
        options.options.map((o) => [o.key, o.lifecycle]),
    ).toEqual([
      ['balb_c', 'active'],
      ['old', 'retired'],
    ])

    const missing = await buildSchemaProposal(
      TEMPLATE_SET_SHEET_COLUMN_LIST_TOOL,
      { ...input, list: 'nothing like it' },
      ctx,
    )

    expect(!missing.ok && missing.message).toContain('No shared list')

    const added = await buildSchemaProposal(
      TEMPLATE_ADD_SHEET_COLUMN_TOOL,
      {
        ...base,
        template: 'Run',
        section: 'Growth',
        name: 'Species',
        type: 'category',
        list: 'strain',
      },
      ctx,
    )

    expect(added.ok).toBe(true)
  })

  it('drafts a whole notebook template in one card, and refuses a taken key', async () => {
    const input = pipelineJsonObjectSchema.parse({
      ...base,
      name: 'p24 ELISA',
      description: 'HIV-1 p24 antigen sandwich ELISA.',
      parts: [{ title: 'Coat plate' }, { title: 'Assay', dayOffset: 1 }],
      blocks: [
        { type: 'step', text: 'Coat the plate.', part: 'Coat plate' },
        { type: 'plate_map', part: 'Assay' },
        { type: 'note', text: 'Read at 450 nm. Fit a 4PL curve.' },
      ],
    })

    const built = await buildSchemaProposal(
      TEMPLATE_CREATE_TOOL,
      input,
      context({ notebook_templates: () => [] }),
    )

    expect(built.ok).toBe(true)

    if (!built.ok) return
    const { action } = built.proposal

    expect(action).toMatchObject({
      kind: 'schema.template_create',
      workspaceId: 'ws',
      key: 'p24_elisa',
      name: 'p24 ELISA',
    })
    expect(
      action?.kind === 'schema.template_create' &&
        action.configuration.placements.length,
    ).toBe(3)
    expect(built.proposal.changes.at(-1)?.after).toBe(
      '2 parts, 1 step, 1 plate map, 1 note',
    )

    const sameName = await buildSchemaProposal(
      TEMPLATE_CREATE_TOOL,
      input,
      context({
        notebook_templates: () => [{ key: 'other', name: 'P24 elisa' }],
      }),
    )

    expect(!sameName.ok && sameName.message).toContain(
      'already a notebook template called',
    )

    const keyTaken = await buildSchemaProposal(
      TEMPLATE_CREATE_TOOL,
      input,
      context({
        notebook_templates: () => [
          { key: 'p24_elisa', name: 'Something else' },
        ],
      }),
    )

    expect(keyTaken.ok && keyTaken.proposal.action).toMatchObject({
      key: 'p24_elisa_2',
    })
  })

  it('replaces a template draft, or starts a draft from a published version', async () => {
    const template = {
      id: 't1',
      key: 'run',
      name: 'Run',
      lifecycle: 'active',
      revision: 3,
    }

    const input = {
      ...base,
      template: 'Run',
      blocks: [{ type: 'step', text: 'Do it.' }],
    }

    const tables = (lifecycle: string) => ({
      notebook_templates: () => [template],
      notebook_template_versions: () => [
        { id: 'v2', version: 2, lifecycle, revision: 5 },
      ],
    })

    const withDraft = await buildSchemaProposal(
      TEMPLATE_UPDATE_TOOL,
      input,
      context(tables('draft')),
    )

    const fresh = await buildSchemaProposal(
      TEMPLATE_UPDATE_TOOL,
      input,
      context(tables('published')),
    )

    expect(withDraft.ok && withDraft.proposal.action).toMatchObject({
      kind: 'schema.template_update',
      draft: { versionId: 'v2', revision: 5 },
    })
    expect(fresh.ok && fresh.proposal.action).toMatchObject({
      kind: 'schema.template_update',
      draft: null,
      templateRevision: 3,
    })
  })

  it('does not retire a sheet definition twice', async () => {
    const built = await buildSchemaProposal(
      SHEET_DEFINITION_RETIRE_TOOL,
      { ...base, definition: 'Growth' },
      context({
        sheet_definitions: () => [
          {
            id: 'd1',
            key: 'growth',
            name: 'Growth',
            lifecycle: 'retired',
            revision: 4,
          },
        ],
      }),
    )

    expect(built).toEqual({ ok: false, message: 'Growth is already retired.' })
  })

  it('reads one record type with its choices and rules', async () => {
    const read = await runSchemaReadTool(
      MODELS_READ_TOOL,
      { model: 'Cell line' },
      context({
        record_models: models,
        record_field_definitions: () => [STATE, PASSAGE],
        model_field_options: () => [
          {
            id: 'o1',
            key: 'frozen',
            label: 'Frozen',
            display_order: 1,
            lifecycle: 'active',
          },
        ],
        model_rules: () => [],
        model_relationship_rules: () => [],
        record_model_versions: () => [],
      }),
    )

    expect(read.isError).toBe(false)

    const body = z
      .object({
        fields: z.array(
          z.object({
            label: z.string(),
            choices: z.array(z.string()).optional(),
          }),
        ),
      })
      .parse(JSON.parse(read.text))

    expect(body.fields[0]).toMatchObject({
      label: 'State',
      choices: ['Frozen'],
    })
    expect(body.fields[1].choices).toBeUndefined()
  })

  it('runs each card through its own call', async () => {
    const rpc = vi.fn((_name: string) => Promise.resolve({}))
    const client = Object.assign(createDataClient(), { rpc })
    const run = (action: SchemaAction) => runSchemaAction(client, action)
    await run({
      kind: 'schema.model_create',
      workspaceId: 'ws',
      parentKey: null,
      key: 'strain',
      name: 'Strain',
      prefix: 'STR',
      description: null,
    })
    await run({
      kind: 'schema.sheet_definition_lifecycle',
      definitionId: 'd1',
      revision: 2,
      retire: false,
    })
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'create_workspace_model',
      'restore_sheet_definition',
    ])
  })
})
