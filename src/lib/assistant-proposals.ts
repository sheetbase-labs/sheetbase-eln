import { z } from 'zod'

import { toWireToolName } from './agent-tool-catalogue'
import type { AgentOperation } from './agent-operations'
import type { AssistantAction } from './assistant-booking'
import type { BenchProposeToolName } from './assistant-bench'
import type { PlanningProposeToolName } from './assistant-planning'
import type { LabworkProposeToolName } from './assistant-labwork'
import type { PlatesProposeToolName } from './assistant-plates'
import type { InstrumentsProposeToolName } from './assistant-instruments'
import type { QcProposeToolName } from './assistant-qc'
import type { StudiesProposeToolName } from './assistant-studies'
import type { AutomationProposeToolName } from './assistant-automation'
import type { PlannerProposeToolName } from './assistant-planner'
import type { UpkeepProposeToolName } from './assistant-upkeep'
import type { FEATURE_ASSISTANTS } from '../features/assistant.gen'
import {
  INPUT_NAME_RE,
  MAX_INPUTS,
  MAX_PARAMETERS,
  MAX_STATEMENT_LENGTH,
  PARAMETER_TYPES,
} from './pipelines/config'
import type { PipelineConfig } from './pipelines/config'
import type { ProviderToolDef } from './ai-providers/types'

const uuid = z.string().uuid()
const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

const shared = { title, summary }

export const proposeNotebookInsertSchema = z.strictObject({
  ...shared,
  recordId: uuid.describe('The notebook record to add the text block to.'),
  afterBlockId: uuid
    .nullish()
    .describe('Block to add it after; leave out to add at the end.'),
  text: z
    .string()
    .min(1)
    .max(8_000)
    .describe(
      'The text of the new block. Blank line between paragraphs; "- " for bullets; "## " for a heading.',
    ),
})

export const proposeNotebookUpdateSchema = z.strictObject({
  ...shared,
  blockId: uuid.describe('The text block to change.'),
  text: z
    .string()
    .min(1)
    .max(8_000)
    .describe('The whole new text of the block, replacing what is there.'),
})

export const proposeFieldsUpdateSchema = z.strictObject({
  ...shared,
  recordId: uuid,
  values: z
    .record(z.string().min(1).max(80), z.unknown())
    .refine((values) => Object.keys(values).length > 0, {
      message: 'Give at least one field.',
    })
    .describe('Field name to new value, only the fields to change.'),
})

export const proposeSheetValuesSchema = z.strictObject({
  ...shared,
  instanceId: uuid,
  localValues: z
    .record(z.string(), z.record(z.string(), z.unknown()))
    .refine((values) => Object.keys(values).length > 0, {
      message: 'Give at least one row.',
    })
    .describe(
      'Row id to { field id: new value }, only the cells to change. Ids come from reading the sheet.',
    ),
})

const pipelineName = z
  .string()
  .regex(INPUT_NAME_RE)
  .refine((value) => value !== 'previous', {
    message: '"previous" is reserved.',
  })

const pipelineStatement = z
  .string()
  .min(1)
  .max(MAX_STATEMENT_LENGTH)
  .describe(
    'SQL. Name an input as a table; write a parameter as {{name}}; the step before is `previous`.',
  )

const pipelineSteps = z
  .array(
    z
      .strictObject({
        name: pipelineName.describe(
          'Lowercase letters, digits and underscores, starting with a letter.',
        ),
        statement: pipelineStatement
          .optional()
          .describe('The SQL of the step. Leave out for a plugin step.'),
        plugin: z
          .strictObject({
            operation: z
              .string()
              .regex(/^plugin\.[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/)
              .describe(
                'The plugin step to run, as `plugin.<plugin>.<step>` (a pipeline step an installed plugin offers).',
              ),
            arguments: z
              .record(z.string(), z.json())
              .describe(
                'What the plugin step is given. A table is `{ "$ref": "previous" }`, `{ "$ref": "inputs.<name>" }` or `{ "$ref": "steps.<step>" }`; a pipeline setting is `{ "$ref": "parameters.<name>" }`; anything else is a plain value.',
              ),
          })
          .optional()
          .describe(
            'Instead of SQL: a step a plugin runs between two other steps. It turns tables into a table, and the next step reads that table as `previous`.',
          ),
      })
      .refine(
        (step) =>
          (step.statement === undefined) !== (step.plugin === undefined),
        {
          message:
            'Give a step either SQL (`statement`) or a `plugin`, not both.',
        },
      ),
  )
  .max(9)
  .describe(
    'Further steps after the first, SQL or plugin. Each reads the step before as `previous`.',
  )

const pipelineDataset = z.string().min(1).max(200)

const pipelineFile = z
  .string()
  .min(1)
  .max(100_000)
  .describe(
    [
      'Instead of statement, steps, inputs and parameters: the whole pipeline as YAML, for steps SQL cannot do (asking a person, acting in the ELN, notifying, no-code steps) or a result that is kept. Mistakes come back with their line.',
      'Example:',
      'inputs:',
      '  readings: { dataset: DS-0298 }',
      'steps:',
      '  - id: low',
      '    filter: { match: all, conditions: [{ column: viability, op: lt, value: "90" }] }',
      '  - id: check',
      '    ask: { question: "Follow these up?", asked_user_ids: [<user id>] }',
      '  - id: plan',
      '    action: { operation: create_study_task, for_each: { $ref: previous }, arguments: { p_title: { $ref: row.vessel }, p_task_type: task } }',
      '  - id: tell',
      '    notify: { subscription_id: <channel id> }',
      'output: { mode: none }',
      'Other steps: join, calculate, check_ranges, flag, sql, python, plugin, lakehouse, remote_job, web_call. Output mode is none, append (dataset_id) or create (dataset_name, schema_version_id).',
    ].join('\n'),
  )

const pipelineInputs = z
  .array(
    z.strictObject({
      name: pipelineName.describe('The table name the SQL uses.'),
      description: z.string().max(400).optional(),
      required: z.boolean().optional(),
      dataset: pipelineDataset
        .optional()
        .describe(
          'The dataset it reads, by name or number (DS-0298). A run then reads its newest version without being asked.',
        ),
    }),
  )
  .max(MAX_INPUTS)
  .describe('What the pipeline reads, by the table name SQL uses.')

const pipelineParameters = z
  .array(
    z.strictObject({
      name: pipelineName,
      type: z.enum(PARAMETER_TYPES),
      required: z.boolean().optional(),
      default: z.json().optional(),
      description: z.string().max(400).optional(),
    }),
  )
  .max(MAX_PARAMETERS)
  .describe('Values chosen when the pipeline is run.')

export const proposePipelineDraftSchema = z
  .strictObject({
    ...shared,
    key: z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,59}$/)
      .describe('Short id: lowercase letters, digits, underscores.'),
    name: z.string().min(1).max(200).describe('The name people see.'),
    description: z.string().max(2000).optional(),
    inputs: pipelineInputs.optional(),
    parameters: pipelineParameters.optional(),
    statement: pipelineStatement.optional(),
    steps: pipelineSteps.optional(),
    file: pipelineFile.optional(),
  })
  .refine(
    (value) => value.statement !== undefined || value.file !== undefined,
    {
      message: 'Give a statement or a file.',
    },
  )

export const proposePipelineStepsSchema = z
  .strictObject({
    ...shared,
    pipelineId: uuid.describe(
      'The pipeline (definition) id. Its draft is edited; if it has none, a new draft is made from the latest published version.',
    ),
    statement: pipelineStatement.optional(),
    steps: pipelineSteps
      .optional()
      .describe(
        'The whole list of further steps, replacing the current ones; leave out to keep them.',
      ),
    inputs: pipelineInputs.optional(),
    parameters: pipelineParameters.optional(),
    file: pipelineFile.optional(),
  })
  .refine(
    (value) =>
      value.statement !== undefined ||
      value.steps !== undefined ||
      value.inputs !== undefined ||
      value.parameters !== undefined ||
      value.file !== undefined,
    { message: 'Give something to change.' },
  )

export const PROPOSAL_TOOLS = {
  'sheetbase.notebook_block.insert': {
    schema: proposeNotebookInsertSchema,
    description:
      'Propose adding a text block to a notebook. The person sees a card with Apply and Dismiss; nothing changes until they apply.',
  },
  'sheetbase.notebook_block.update': {
    schema: proposeNotebookUpdateSchema,
    description:
      'Propose replacing the text of one notebook text block. The person sees a card with Apply and Dismiss; nothing changes until they apply.',
  },
  'sheetbase.record.custom_fields.update': {
    schema: proposeFieldsUpdateSchema,
    description:
      'Propose new values for fields on a record. The person sees a card with Apply and Dismiss; nothing changes until they apply.',
  },
  'sheetbase.sheet_instance.update': {
    schema: proposeSheetValuesSchema,
    description:
      'Propose new values for cells in a sheet’s own columns. The person sees a card with Apply and Dismiss; nothing changes until they apply.',
  },
  'sheetbase.pipeline_definition.draft': {
    schema: proposePipelineDraftSchema,
    description:
      'Propose a new pipeline with a first draft: its name, the datasets it reads, its settings and its steps of any kind. Never published; a person reviews and publishes it. The person sees a card with Apply and Dismiss; nothing changes until they apply.',
  },
  'sheetbase.pipeline_definition.update_draft': {
    schema: proposePipelineStepsSchema,
    description:
      'Propose changes to the steps, inputs, parameters or output of an existing pipeline’s draft. Read the current pipeline first (canonical read of pipeline_definitions and pipeline_definition_versions). Never published. The person sees a card with Apply and Dismiss; nothing changes until they apply.',
  },
} as const

export type ProposalToolName = keyof typeof PROPOSAL_TOOLS

export function isProposalTool(name: string): name is ProposalToolName {
  return Object.hasOwn(PROPOSAL_TOOLS, name)
}

export function proposalToolDefs(): ProviderToolDef[] {
  return Object.keys(PROPOSAL_TOOLS).flatMap((name) => {
    if (!isProposalTool(name)) return []

    const { $schema: _ignored, ...parameters } = z.toJSONSchema(
      PROPOSAL_TOOLS[name].schema,
      { io: 'input' },
    )

    return [
      {
        name: toWireToolName(name),
        description: PROPOSAL_TOOLS[name].description,
        parameters,
      },
    ]
  })
}

export interface ProposalChange {
  label: string
  before: string | null
  after: string
}

type ToolOfAssistant<T> = T extends { readonly __tool?: infer Name }
  ? Exclude<Name, undefined>
  : never

type FeatureProposeTools = ToolOfAssistant<(typeof FEATURE_ASSISTANTS)[number]>

export interface AssistantProposal {
  tool:
    | ProposalToolName
    | `sheetbase.booking.${'create' | 'move' | 'cancel'}`
    | BenchProposeToolName
    | PlanningProposeToolName
    | UpkeepProposeToolName
    | FeatureProposeTools
    | LabworkProposeToolName
    | PlatesProposeToolName
    | QcProposeToolName
    | StudiesProposeToolName
    | InstrumentsProposeToolName
    | AutomationProposeToolName
    | PlannerProposeToolName
    | `plugin.${string}.${string}`
  title: string
  summary: string

  target: string
  deepLink: string | null
  changes: ProposalChange[]

  operation?: AgentOperation

  action?: AssistantAction

  followUp?: {
    kind: 'pipeline_definition.create_version'
    workspaceId: string
    configuration: PipelineConfig
  }
}

const proposalOutputSchema = z.object({
  proposal: z.record(z.string(), z.json()),
})

const assistantProposalValue = z.custom<AssistantProposal>(
  (value) => z.record(z.string(), z.json()).safeParse(value).success,
)

export function proposalFromOutput<Value>(
  output: Value,
): AssistantProposal | null {
  const parsed = proposalOutputSchema.safeParse(output)

  if (!parsed.success) return null
  const proposal = parsed.data.proposal

  if (
    !('tool' in proposal) ||
    !('operation' in proposal || 'action' in proposal) ||
    !('changes' in proposal)
  )
    return null

  return assistantProposalValue.parse(proposal)
}

export function plainWords(text: string): string {
  return text
    .replaceAll(/\b(?:p_)?[a-z]+(?:_[a-z0-9]+)+\b/g, (word) =>
      word.replace(/^p_/, '').replaceAll('_', ' '),
    )
    .replaceAll(/\b[a-z]{2,}(?:[A-Z][a-z0-9]+)+\b/g, (word) =>
      /[A-Z][a-z0-9]{2,}/.test(word)
        ? word.replaceAll(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)
        : word,
    )
}

export function plainProposal(proposal: AssistantProposal): AssistantProposal {
  return {
    ...proposal,
    title: plainWords(proposal.title),
    summary: plainWords(proposal.summary),
  }
}
