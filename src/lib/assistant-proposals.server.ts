import { z } from 'zod'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { toJsonObject } from '#/lib/json'
import { PAYLOAD_SCHEMA_VERSION, validateBlock } from './blocks'
import { plainTextToRichText } from './blocks/plain-text'
import { isRichTextPayload, richTextToPlainText } from './blocks/rich-text-data'
import type { DataClient } from './data-client'
import { recordDestination, sheetPath } from './navigation'
import { fetchRecordById } from './scientific-records'
import { toBlock } from './notebook-data'
import type { BlockWire } from './notebook-data'
import { sheetInstanceFromWire } from './sheet-instance-data'
import { sheetInstanceStateSchema } from './sheet-instance'
import { findDataset } from './assistant-datasets.server'
import { PROPOSAL_TOOLS, isProposalTool } from './assistant-proposals'
import type {
  AssistantProposal,
  ProposalChange,
  ProposalToolName,
} from './assistant-proposals'
import {
  getPipelineDefinition,
  listPipelineDefinitionVersions,
} from './pipelines/data'
import {
  PIPELINE_CONFIG_VERSION,
  validatePipelineConfig,
} from './pipelines/config'
import type {
  PipelineConfig as StoredVersionConfig,
  PipelineInput,
  PipelineParameter,
} from './pipelines/config'
import {
  configFromView,
  configView,
  viewSupported,
} from './pipelines/config-view'
import type {
  PipelineConfigView as PipelineConfig,
  PipelineViewStep as PipelineStep,
} from './pipelines/config-view'
import { readStoredConfig } from './pipelines/step-list'
import { pipelineJsonValueSchema } from './pipelines/types'
import {
  checkVersionFile,
  datasetsNamedIn,
  versionFileText,
} from './pipelines/version-file'

export type ProposalOutcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const MAX_SHOWN = 240

function clip(text: string): string {
  const tidy = text
    .replaceAll(/[ \t]+/g, ' ')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim()

  return tidy.length <= MAX_SHOWN ? tidy : `${tidy.slice(0, MAX_SHOWN)}…`
}

function show(value: z.core.util.JSONType | undefined): string | null {
  if (value === undefined || value === null || value === '') return null

  const text = z.string().safeParse(value)

  return clip(text.success ? text.data : JSON.stringify(value))
}

async function fetchBlock(client: DataClient, blockId: string) {
  const rows = await client.list<BlockWire>(
    'blocks',
    `?id=eq.${encodeURIComponent(blockId)}`,
  )

  return rows.at(0) ? toBlock(rows[0]) : null
}

type PipelineArgs = Partial<
  Pick<
    z.infer<
      (typeof PROPOSAL_TOOLS)['sheetbase.pipeline_definition.draft']['schema']
    >,
    'description' | 'statement' | 'steps' | 'inputs' | 'parameters'
  >
>

type Read<T> = { ok: true; value: T } | { ok: false; message: string }

/** The ids of the datasets a pipeline names, by what it calls them. */
async function datasetIds(
  client: DataClient,
  names: readonly string[],
): Promise<Read<Record<string, string>>> {
  const ids: Record<string, string> = {}

  const found = await Promise.all(
    names.map((name) => findDataset({ client }, name)),
  )

  for (const [index, dataset] of found.entries()) {
    if (!dataset.ok) return dataset
    ids[names[index]] = dataset.value.id
  }

  return { ok: true, value: ids }
}

/** Puts dataset ids where the arguments name a dataset. */
async function withDatasets<T extends PipelineArgs>(
  client: DataClient,
  args: T,
): Promise<Read<T>> {
  const named = (args.inputs ?? []).flatMap((input) =>
    input.dataset ? [input.dataset] : [],
  )

  const ids = await datasetIds(client, named)

  if (!ids.ok) return ids

  return {
    ok: true,
    value: {
      ...args,
      inputs: args.inputs?.map((input) =>
        input.dataset ? { ...input, dataset: ids.value[input.dataset] } : input,
      ),
    },
  }
}

/** A whole pipeline given as a file, in the mode it already has. */
async function configFromFile(
  client: DataClient,
  file: string,
  current: StoredVersionConfig | null,
): Promise<Read<StoredVersionConfig>> {
  const datasets = await datasetIds(client, datasetsNamedIn(file))

  if (!datasets.ok) return datasets

  const { config, problems } = checkVersionFile(file, {
    datasets: datasets.value,
    pythonRuntime: current?.pythonRuntime,
  })

  if (!config)
    return {
      ok: false,
      message: `That pipeline is not valid: ${problems
        .map((problem) => `line ${problem.line}: ${problem.message}`)
        .join('; ')}`,
    }

  return {
    ok: true,
    value: {
      ...config,
      mode: current?.mode === 'advanced' ? 'advanced' : 'standard',
    },
  }
}

/** What each part of a pipeline says, for a card that shows what changes. */
function configParts(config: StoredVersionConfig): Array<[string, string]> {
  const file = versionFileText(config, { pipeline: '-' })

  const written = z
    .object({
      inputs: z.json().optional(),
      parameters: z.json().optional(),
      output: z.json().optional(),
      outputs: z.json().optional(),
      steps: z
        .array(z.object({ id: z.string() }).catchall(z.json()))
        .default([]),
    })
    .parse(parseYaml(file))

  const text = (value: z.core.util.JSONType) =>
    stringifyYaml(value, { lineWidth: 0 }).trim()

  return [
    ...(written.inputs ? [['Inputs', text(written.inputs)] as const] : []),
    ...(written.parameters
      ? [['Parameters', text(written.parameters)] as const]
      : []),
    ...written.steps.map(
      ({ id, ...step }) => [`Step · ${id}`, text(step)] as const,
    ),
    ['Result', text(written.output ?? written.outputs ?? {})] as const,
  ].map(([label, value]) => [label, value])
}

function partChanges(
  before: StoredVersionConfig | null,
  after: StoredVersionConfig,
): ProposalChange[] {
  const was = new Map(before ? configParts(before) : [])
  const now = new Map(configParts(after))

  return [
    ...[...now].flatMap(([label, text]) =>
      was.get(label) === text
        ? []
        : [
            {
              label,
              before: show(was.get(label)),
              after: show(text) ?? '(empty)',
            },
          ],
    ),
    ...[...was].flatMap(([label, text]) =>
      now.has(label) ? [] : [{ label, before: show(text), after: '(removed)' }],
    ),
  ]
}

type StoredPipelineConfig = Omit<StoredVersionConfig, 'parameters' | 'inputs'> &
  Partial<Pick<StoredVersionConfig, 'parameters' | 'inputs'>>

const storedPipelineConfigValue = z.custom<StoredPipelineConfig>(
  (value) => z.record(z.string(), z.json()).safeParse(value).success,
)

function storedPipelineConfig(
  configuration: z.core.util.JSONType,
): PipelineConfig {
  const stored = storedPipelineConfigValue.parse(configuration)

  return configView({
    ...stored,
    parameters: stored.parameters ?? [],
    inputs: stored.inputs ?? [],
  })
}

function blankPipelineConfig(): PipelineConfig {
  return {
    configVersion: PIPELINE_CONFIG_VERSION,
    mode: 'standard',
    parameters: [],
    inputs: [],
    transform: { language: 'sql', statement: '' },
    output: { mode: 'none', datasetLabel: '' },
  }
}

function applyPipelineArgs(
  base: PipelineConfig,
  args: PipelineArgs,
): PipelineConfig {
  const next: PipelineConfig = { ...base }

  if (args.description !== undefined) next.description = args.description

  if (args.inputs) {
    next.inputs = args.inputs.map((input): PipelineInput => {
      const entry: PipelineInput = {
        name: input.name,
        required: input.required ?? true,
      }

      if (input.description) entry.description = input.description

      if (input.dataset) entry.datasetId = input.dataset

      return entry
    })
  }

  if (args.parameters) {
    next.parameters = args.parameters.map((parameter): PipelineParameter => {
      const required = parameter.required ?? false

      const entry: PipelineParameter = {
        name: parameter.name,
        type: parameter.type,
        required,
      }

      if (parameter.default !== undefined && !required)
        entry.default = parameter.default

      if (parameter.description) entry.description = parameter.description

      return entry
    })
  }

  if (args.statement !== undefined) {
    next.transform = { ...base.transform, statement: args.statement }
  }

  if (args.steps) {
    const existing = base.steps ?? []
    next.steps = args.steps.map((step): PipelineStep => {
      const kept = existing.find((entry) => entry.name === step.name)

      if (step.plugin) {
        const { contract: _contract, ...rest } = kept ?? {}

        return {
          ...rest,
          name: step.name,
          language: 'plugin',
          statement: '',
          plugin: step.plugin,
        }
      }

      const statement = step.statement ?? ''

      if (kept?.language === 'plugin') {
        const { plugin: _plugin, ...rest } = kept

        return { ...rest, language: 'sql', statement }
      }

      return kept
        ? { ...kept, statement }
        : { name: step.name, language: 'sql', statement }
    })

    if (next.steps.length === 0) delete next.steps
  }

  return next
}

function pipelineStatements(config: PipelineConfig): Array<[string, string]> {
  return [
    ['First step', config.transform.statement],
    ...(config.steps ?? []).map((step): [string, string] => [
      `Step · ${step.name}`,
      step.plugin
        ? `Plugin step ${step.plugin.operation}\n${JSON.stringify(step.plugin.arguments, null, 2)}`
        : step.statement,
    ]),
  ]
}

function listNames(items: Array<{ name: string }> | undefined): string | null {
  return items && items.length > 0
    ? items.map((item) => item.name).join(', ')
    : null
}

function pipelineChanges(
  before: PipelineConfig | null,
  after: PipelineConfig,
): ProposalChange[] {
  const changes: ProposalChange[] = []
  const was = new Map(before ? pipelineStatements(before) : [])
  const now = pipelineStatements(after)

  for (const [label, statement] of now) {
    const previous = was.get(label) ?? null

    if (previous === statement) continue
    changes.push({
      label,
      before: previous === null ? null : show(previous),
      after: show(statement) ?? '(empty)',
    })
  }

  for (const [label, statement] of was) {
    if (!now.some(([name]) => name === label)) {
      changes.push({ label, before: show(statement), after: '(removed)' })
    }
  }

  const beforeInputs = listNames(before?.inputs)
  const afterInputs = listNames(after.inputs)

  if (beforeInputs !== afterInputs) {
    changes.push({
      label: 'Inputs',
      before: beforeInputs,
      after: afterInputs ?? '(none)',
    })
  }

  const beforeParameters = listNames(before?.parameters)
  const afterParameters = listNames(after.parameters)

  if (beforeParameters !== afterParameters) {
    changes.push({
      label: 'Parameters',
      before: beforeParameters,
      after: afterParameters ?? '(none)',
    })
  }

  return changes
}

function configProblem(config: PipelineConfig): string | null {
  const errors = validatePipelineConfig(configFromView(config)).filter(
    (error) => !error.field.startsWith('output'),
  )

  return errors.length > 0
    ? `That pipeline is not valid: ${errors
        .map((error) => `${error.field} ${error.message}`)
        .join('; ')}`
    : null
}

/** The version a card saves, and what it changes, from either way of saying it. */
async function draftFrom(
  client: DataClient,
  args: PipelineArgs & { file?: string },
  stored: z.core.util.JSONType | null,
): Promise<
  Read<{ configuration: StoredVersionConfig; changes: ProposalChange[] }>
> {
  const current = stored === null ? null : readStoredConfig(stored)

  if (current?.mode === 'simple')
    return {
      ok: false,
      message:
        'This is a Simple pipeline, one sentence with no steps to change. Offer to convert it to Standard first.',
    }

  if (args.file !== undefined) {
    const read = await configFromFile(client, args.file, current)

    if (!read.ok) return read

    const configuration = {
      ...read.value,
      description: args.description ?? read.value.description,
    }

    return {
      ok: true,
      value: { configuration, changes: partChanges(current, configuration) },
    }
  }

  // The short form only knows SQL and plugin steps, and would drop the rest.
  if (
    current &&
    (!viewSupported(current) || current.steps.some((step) => 'form' in step))
  )
    return {
      ok: false,
      message: `This pipeline has steps the short form would lose. Send all of it as \`file\`, starting from:\n${versionFileText(current, { pipeline: '-' })}`,
    }

  const named = await withDatasets(client, args)

  if (!named.ok) return named
  const before = stored === null ? null : storedPipelineConfig(stored)

  const view = applyPipelineArgs(before ?? blankPipelineConfig(), named.value)
  const problem = configProblem(view)

  if (problem) return { ok: false, message: problem }

  return {
    ok: true,
    value: {
      configuration: configFromView(view),
      changes: pipelineChanges(before, view),
    },
  }
}

type ProposalArguments<T extends ProposalToolName> = z.infer<
  (typeof PROPOSAL_TOOLS)[T]['schema']
>

function toolArguments<T extends ProposalToolName>(
  _name: T,

  args: Record<string, z.core.util.JSONType>,
): ProposalArguments<T> {
  // SAFETY: buildAssistantProposal parsed these arguments against this tool's schema before dispatching here.
  return args as ProposalArguments<T>
}

export async function buildAssistantProposal(
  client: DataClient,
  workspaceId: string,
  name: string,

  args: Record<string, z.core.util.JSONType>,
): Promise<ProposalOutcome> {
  if (!isProposalTool(name)) {
    return { ok: false, message: 'That tool is not available.' }
  }

  const parsed = PROPOSAL_TOOLS[name].schema.safeParse(args)

  if (!parsed.success) {
    return {
      ok: false,
      message: `The proposal was not valid: ${parsed.error.issues
        .map(
          (issue) => `${issue.path.join('.') || 'arguments'} ${issue.message}`,
        )
        .join('; ')}`,
    }
  }

  if (
    (name === 'sheetbase.pipeline_definition.draft' ||
      name === 'sheetbase.pipeline_definition.update_draft') &&
    !z
      .object({
        parameters: z
          .array(z.object({ default: pipelineJsonValueSchema.optional() }))
          .optional(),
      })
      .safeParse(args).success
  ) {
    return {
      ok: false,
      message:
        'The proposal was not valid: parameter defaults must contain only finite JSON values.',
    }
  }

  const { title, summary } = toolArguments(name, args)

  switch (name) {
    case 'sheetbase.notebook_block.insert': {
      const input = toolArguments(name, args)
      const recordId = input.recordId
      const record = await fetchRecordById(client, recordId)

      if (!record) return { ok: false, message: 'That record was not found.' }
      const payload = plainTextToRichText(input.text)

      if (!validateBlock({ type: 'rich_text', payload }).ok) {
        return { ok: false, message: 'That text could not be made a block.' }
      }

      const afterBlockId = input.afterBlockId ?? null

      return {
        ok: true,
        proposal: {
          tool: name,
          title,
          summary,
          target: `${record.identifier} · ${record.title}`,
          deepLink: recordDestination(record.kind, record.id),
          changes: [
            {
              label: 'New text block',
              before: null,
              after: clip(String(input.text)),
            },
          ],
          operation: {
            kind: 'notebook_block.insert',
            recordId,
            afterBlockId,
            block: {
              type: 'rich_text',
              payload: toJsonObject(payload),
              payloadSchemaVersion: PAYLOAD_SCHEMA_VERSION,
            },
            expectedRevision: record.structureVersion,
          },
        },
      }
    }

    case 'sheetbase.notebook_block.update': {
      const input = toolArguments(name, args)
      const block = await fetchBlock(client, input.blockId)

      if (!block) return { ok: false, message: 'That block was not found.' }

      if (block.type !== 'rich_text' || !isRichTextPayload(block.payload)) {
        return {
          ok: false,
          message: 'Only text blocks can be changed this way.',
        }
      }

      const record = await fetchRecordById(client, block.recordId)
      const payload = plainTextToRichText(input.text)

      return {
        ok: true,
        proposal: {
          tool: name,
          title,
          summary,
          target: record
            ? `${record.identifier} · ${record.title}`
            : 'Notebook',
          deepLink: record ? recordDestination(record.kind, record.id) : null,
          changes: [
            {
              label: 'Text block',
              before: show(richTextToPlainText(block.payload)),
              after: clip(String(input.text)),
            },
          ],
          operation: {
            kind: 'notebook_block.update',
            blockId: block.id,
            expectedVersion: block.version,
            payload: toJsonObject(payload),
            payloadSchemaVersion: block.payloadSchemaVersion,
          },
        },
      }
    }

    case 'sheetbase.record.custom_fields.update': {
      const input = toolArguments(name, args)
      const record = await fetchRecordById(client, input.recordId)

      if (!record) return { ok: false, message: 'That record was not found.' }
      const values = input.values
      const current = record.customFields ?? {}

      return {
        ok: true,
        proposal: {
          tool: name,
          title,
          summary,
          target: `${record.identifier} · ${record.title}`,
          deepLink: recordDestination(record.kind, record.id),
          changes: Object.entries(values).map(([field, value]) => ({
            label: field,
            before: show(current[field]),
            after: show(z.json().safeParse(value).data) ?? '(empty)',
          })),
          operation: {
            kind: 'record.custom_fields.update',
            recordId: record.id,
            expectedMetadataVersion: record.metadataVersion,
            values: toJsonObject(values),
          },
        },
      }
    }

    case 'sheetbase.sheet_instance.update': {
      const input = toolArguments(name, args)

      const rows = await client.list<unknown>(
        'sheet_instances',
        `?id=eq.${encodeURIComponent(input.instanceId)}&limit=1`,
      )

      if (rows.length === 0) {
        return { ok: false, message: 'That sheet was not found.' }
      }

      const instance = sheetInstanceFromWire(rows[0])

      const patch = input.localValues

      const localValues = { ...instance.state.localValues }

      const fieldLabels = new Map(
        instance.state.localFields.map((field) => [field.fieldId, field.label]),
      )

      const changes: AssistantProposal['changes'] = []

      for (const [rowId, cells] of Object.entries(patch)) {
        // SAFETY: the merged state is parsed by sheetInstanceStateSchema below, before the cells are proposed.
        localValues[rowId] = {
          ...localValues[rowId],
          ...cells,
        } as (typeof localValues)[string]

        for (const [fieldId, value] of Object.entries(cells)) {
          const label = fieldLabels.get(fieldId) ?? fieldId

          changes.push({
            label: `${label} · ${rowId}`,
            before: show(instance.state.localValues[rowId]?.[fieldId]),
            after: show(z.json().safeParse(value).data) ?? '(empty)',
          })
        }
      }

      const state = { ...instance.state, localValues }
      const checked = sheetInstanceStateSchema.safeParse(state)

      if (!checked.success) {
        return {
          ok: false,
          message: `Those values do not fit the sheet: ${checked.error.issues
            .map((issue) => issue.message)
            .join('; ')}`,
        }
      }

      return {
        ok: true,
        proposal: {
          tool: name,
          title,
          summary,
          target: instance.name,
          deepLink: sheetPath(instance.id),
          changes,
          operation: {
            kind: 'sheet_instance.update',
            instanceId: instance.id,
            expectedRevision: instance.revision,
            state: toJsonObject(checked.data),
          },
        },
      }
    }

    case 'sheetbase.pipeline_definition.draft': {
      const spec = toolArguments(name, args)

      const built = await draftFrom(client, spec, null)

      if (!built.ok) return built
      const { configuration, changes } = built.value

      return {
        ok: true,
        proposal: {
          tool: name,
          title,
          summary,
          target: 'New pipeline',
          deepLink: null,
          changes: [
            { label: 'Pipeline', before: null, after: spec.name },
            ...changes,
          ],
          operation: {
            kind: 'pipeline_definition.create',
            workspaceId,
            key: spec.key,
            name: spec.name,
            description: spec.description ?? null,
          },
          followUp: {
            kind: 'pipeline_definition.create_version',
            workspaceId,
            configuration,
          },
        },
      }
    }

    case 'sheetbase.pipeline_definition.update_draft': {
      const spec = toolArguments(name, args)
      const definition = await getPipelineDefinition(client, spec.pipelineId)

      if (!definition) {
        return { ok: false, message: 'That pipeline was not found.' }
      }

      if (definition.lifecycle !== 'active') {
        return { ok: false, message: 'That pipeline is retired.' }
      }

      const versions = await listPipelineDefinitionVersions(
        client,
        definition.id,
      )

      const draft = versions.find((version) => version.lifecycle === 'draft')
      const latest = draft ?? versions.find((v) => v.lifecycle === 'published')

      const built = await draftFrom(
        client,
        spec,
        latest ? latest.configuration : null,
      )

      if (!built.ok) return built
      const { configuration, changes } = built.value

      if (changes.length === 0) {
        return { ok: false, message: 'That would not change anything.' }
      }

      return {
        ok: true,
        proposal: {
          tool: name,
          title,
          summary,
          target: `${definition.display_id ?? definition.key} · ${definition.name}${draft ? ' · Draft' : ' · New draft'}`,
          deepLink: `/pipelines/${definition.id}/steps`,
          changes,
          operation: draft
            ? {
                kind: 'pipeline_definition.update_draft',
                workspaceId,
                versionId: draft.id,
                expectedRevision: Number(draft.revision),
                configuration,
              }
            : {
                kind: 'pipeline_definition.create_version',
                workspaceId,
                definitionId: definition.id,
                expectedDefinitionRevision: Number(definition.revision),
                configuration,
              },
        },
      }
    }
  }
}
