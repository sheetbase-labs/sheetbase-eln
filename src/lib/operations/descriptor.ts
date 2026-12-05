import type { Scope } from '../api-credential-scopes'
import type { EventCatalogueEntry, EventFamily } from '../event-catalogue'
import type { LabField, LabRpc, LabType } from '../lab-api-surface'
import type {
  PipelineActionArgument,
  PipelineActionArgumentType,
  PipelineActionDefinition,
} from '../pipelines/actions'

export type OperationScope = Scope

export type OperationInputType = LabType

export interface OperationInput {
  name: string
  type: OperationInputType

  required: boolean

  nullable?: boolean

  description?: string

  server?: 'idempotency' | 'workspace'
}

export interface OperationEvent {
  name: string
  family: EventFamily
  summary: string

  producer: {
    entityType: string
    operation: string
    when?: { key: string; equals?: string; notEquals?: string }
  }
  notes?: string
}

export interface OperationAssistant {
  tool: string

  presentation?: 'card' | 'answer'

  vocabulary?: 'propose' | 'read' | 'operation'
}

export interface OperationPipeline {
  label?: string

  description?: string

  proposalKind?: string

  omitFromResult?: readonly string[]
}

export interface OperationDescriptor {
  name: string

  label: string

  description: string

  kind: 'read' | 'write'

  scope?: Scope
  inputs: readonly OperationInput[]

  result?: string

  rpc?: string

  api?: 'lab' | 'elsewhere'

  summary?: string
  assistant?: OperationAssistant
  pipeline?: OperationPipeline
  events?: readonly OperationEvent[]

  docsPage?: string

  source?: string
}

export function defineOperation<const T extends OperationDescriptor>(
  descriptor: T,
): T {
  return descriptor
}

export function defineOperations<
  const T extends readonly OperationDescriptor[],
>(descriptors: T): T {
  return descriptors
}

export const input = (
  name: string,
  type: OperationInputType,
  required = true,
  nullable = false,
): OperationInput => ({ name, type, required, nullable })

export const operationRpc = (op: OperationDescriptor): string =>
  op.rpc ?? op.name

export const operationScope = (op: OperationDescriptor): Scope =>
  op.scope ?? (op.kind === 'read' ? 'lab:read' : 'lab:write')

export const operationPresentation = (
  op: OperationDescriptor,
): 'card' | 'answer' =>
  op.assistant?.presentation ?? (op.kind === 'read' ? 'answer' : 'card')

export const operationVocabulary = (
  op: OperationDescriptor,
): 'propose' | 'read' | 'operation' =>
  op.assistant?.vocabulary ??
  (operationPresentation(op) === 'answer' ? 'read' : 'propose')

export function labRpcsFromOperations(
  operations: readonly OperationDescriptor[],
) {
  const out: Record<string, LabRpc> = {}

  for (const op of operations) {
    if (!op.summary || op.api === 'elsewhere') continue
    out[operationRpc(op)] = {
      summary: op.summary,
      description: op.description,
      scope: operationScope(op),
      params: op.inputs.map((field): LabField => [
        field.name,
        field.type,
        field.required ? 1 : 0,
      ]),
      result: op.result ?? 'json',
    }
  }

  return out
}

export function paramNotesFromOperations(
  operations: readonly OperationDescriptor[],
) {
  const out: Record<string, string> = {}

  for (const op of operations)
    for (const field of op.inputs)
      if (field.description && !(field.name in out))
        out[field.name] = field.description

  return out
}

const PIPELINE_TYPES: Partial<
  Record<OperationInputType, PipelineActionArgumentType>
> = {
  uuid: 'uuid',
  'uuid[]': 'uuid[]',
  ts: 'timestamptz',
  text: 'text',
  bool: 'boolean',
  date: 'date',
  int: 'integer',
  bigint: 'bigint',
  num: 'numeric',
  json: 'jsonb',
  'text[]': 'text[]',
}

export function pipelineActionsFrom(
  operations: readonly OperationDescriptor[],
): PipelineActionDefinition[] {
  const out: PipelineActionDefinition[] = []

  for (const op of operations) {
    if (!op.pipeline) continue

    const action: PipelineActionDefinition = {
      operation: op.name,
      rpc: operationRpc(op),
      label: op.pipeline.label ?? op.label,
      description: op.pipeline.description ?? op.description,
      arguments: op.inputs.map((field): PipelineActionArgument => {
        const type = PIPELINE_TYPES[field.type]

        if (!type)
          throw new Error(
            `${op.name}.${field.name}: a pipeline action cannot take ${field.type}.`,
          )

        const argument: PipelineActionArgument = {
          name: field.name,
          type,
          required: field.required,
          nullable: field.nullable ?? false,
        }

        if (field.server) argument.server = field.server

        return argument
      }),
      proposalKind: op.pipeline.proposalKind,
    }

    if (op.pipeline.omitFromResult)
      action.omitFromResult = op.pipeline.omitFromResult
    out.push(action)
  }

  return out
}

export function assistantToolsFrom(
  operations: readonly OperationDescriptor[],
  vocabulary: 'propose' | 'read' | 'operation',
): string[] {
  return operations.flatMap((op) =>
    op.assistant && operationVocabulary(op) === vocabulary
      ? [op.assistant.tool]
      : [],
  )
}

export function eventEntriesFrom(
  operations: readonly OperationDescriptor[],
  consumers: EventCatalogueEntry['consumers'],
): EventCatalogueEntry[] {
  return operations.flatMap((op) =>
    (op.events ?? []).map((event): EventCatalogueEntry => {
      const entry = {
        name: event.name,
        family: event.family,
        summary: event.summary,
        producer: event.producer,
        wireName: event.name,
        status: 'stable',
        introducedIn: 'lab-01',
        consumers,
      } satisfies EventCatalogueEntry

      if (event.notes) return { ...entry, notes: event.notes }

      return entry
    }),
  )
}

export function operationDocStub(op: OperationDescriptor): string {
  const rows = op.inputs
    .map(
      (field) =>
        `| \`${field.name}\` | ${field.type} | ${field.required ? 'yes' : 'no'} | ${field.description ?? ''} |`,
    )
    .join('\n')

  const events = (op.events ?? [])
    .map((event) => `- \`${event.name}\`: ${event.summary}`)
    .join('\n')

  return [
    `### \`${operationRpc(op)}\``,
    '',
    op.summary ?? op.label,
    '',
    op.description,
    '',
    `Scope: \`${operationScope(op)}\`. Returns \`${op.result ?? 'json'}\`.`,
    '',
    '| Parameter | Type | Required | Notes |',
    '|---|---|---|---|',
    rows,
    ...(events ? ['', 'Events:', '', events] : []),
    '',
  ].join('\n')
}
