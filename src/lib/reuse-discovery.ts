import type { NotebookRecord } from './notebook-data'
import type { NotebookTemplateConfiguration } from './notebook-template'
import type { SheetDefinitionConfiguration } from './sheet-definition'

export interface PurposeFacetOption {
  tag: string
  count: number
}

export function derivePurposeFacets(
  templates: ReadonlyArray<Pick<NotebookRecord, 'tags'>>,
): PurposeFacetOption[] {
  const counts = new Map<string, number>()

  for (const template of templates) {
    for (const tag of new Set(template.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }

  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

export function matchesPurposeFacet(
  tags: ReadonlyArray<string>,
  purpose: string,
): boolean {
  if (purpose === 'all') return true

  return tags.includes(purpose)
}

export const PROTOCOL_LIFECYCLE_STATES = [
  'draft',
  'under_review',
  'active',
  'archived',
] as const

export type ProtocolLifecycleState = (typeof PROTOCOL_LIFECYCLE_STATES)[number]

export const PROTOCOL_LIFECYCLE_LABEL: Record<ProtocolLifecycleState, string> =
  {
    draft: 'Draft',
    under_review: 'Under review',
    active: 'Active',
    archived: 'Archived',
  }

export function protocolLifecycleState(
  template: Pick<NotebookRecord, 'status' | 'archivedAt'>,
): ProtocolLifecycleState {
  if (template.archivedAt) return 'archived'

  if (template.status === 'under_review') return 'under_review'

  if (template.status === 'active') return 'active'

  return 'draft'
}

export function matchesProtocolLifecycle(
  template: Pick<NotebookRecord, 'status' | 'archivedAt'>,
  filter: 'all' | ProtocolLifecycleState,
): boolean {
  if (filter === 'all') return true

  return protocolLifecycleState(template) === filter
}

export type ReuseBadgeVariant =
  | 'default'
  | 'secondary'
  | 'outline'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'violet'

export function versionLifecycleBadgeVariant(
  lifecycle: string,
): ReuseBadgeVariant {
  if (lifecycle === 'published') return 'success'

  if (lifecycle === 'retired') return 'warning'

  return 'outline'
}

export function parentLifecycleBadgeVariant(
  lifecycle: string,
): ReuseBadgeVariant {
  if (lifecycle === 'active') return 'success'

  if (lifecycle === 'retired') return 'warning'

  return 'outline'
}

export interface NotebookTemplateRequiredParameter {
  id: string
  key: string
  label: string

  detail: string
  hasDefault: boolean
}

export interface NotebookTemplateRequirementSummary {
  parameterCount: number
  requiredCount: number
  optionalCount: number

  requiredParameters: NotebookTemplateRequiredParameter[]
  placements: {
    total: number
    narrative: number
    sheet: number
    placeholder: number
  }

  mappedTemplateParameterIds: string[]
}

export interface ParameterTypeSummary {
  kind: string
  valueType?: string
  modelKey?: string
  contract?: { mode?: string }
}

export function parameterKindDetail(type: ParameterTypeSummary): string {
  if (type.kind === 'scalar') return `scalar · ${type.valueType ?? 'value'}`

  if (type.kind === 'record') return `record · ${type.modelKey ?? 'record'}`

  if (type.kind === 'dataset' || type.kind === 'dataset-version') {
    const mode = type.contract?.mode

    return mode === undefined ? type.kind : `${type.kind} · ${mode}`
  }

  return type.kind
}

export function summarizeNotebookTemplateRequirements(
  configuration: NotebookTemplateConfiguration,
): NotebookTemplateRequirementSummary {
  const requiredParameters = configuration.parameters
    .filter((parameter) => parameter.required)
    .map((parameter) => ({
      id: parameter.id,
      key: parameter.key,
      label: parameter.label,
      detail: parameterKindDetail(parameter.type),
      hasDefault: parameter.defaultValue !== undefined,
    }))

  let narrative = 0
  let sheet = 0
  let placeholder = 0
  const mapped = new Set<string>()

  for (const placement of configuration.placements) {
    if (placement.kind === 'narrative') narrative += 1
    else if (placement.kind === 'sheet') {
      sheet += 1

      for (const mapping of placement.parameterMappings) {
        mapped.add(mapping.templateParameterId)
      }
    } else placeholder += 1
  }

  return {
    parameterCount: configuration.parameters.length,
    requiredCount: requiredParameters.length,
    optionalCount: configuration.parameters.length - requiredParameters.length,
    requiredParameters,
    placements: {
      total: configuration.placements.length,
      narrative,
      sheet,
      placeholder,
    },
    mappedTemplateParameterIds: [...mapped],
  }
}

function pluralise(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`
}

export function notebookTemplateNeedsLine(
  summary: Pick<
    NotebookTemplateRequirementSummary,
    'parameterCount' | 'requiredCount' | 'optionalCount' | 'placements'
  >,
): string {
  const parameterPart =
    summary.parameterCount === 0
      ? 'No parameters'
      : [
          summary.requiredCount > 0
            ? pluralise(summary.requiredCount, 'required', 'required')
            : null,
          summary.optionalCount > 0
            ? pluralise(summary.optionalCount, 'optional', 'optional')
            : null,
        ]
          .filter((part): part is string => part !== null)
          .join(' · ')

  return `${parameterPart} · ${pluralise(summary.placements.total, 'placement')}`
}

export type NotebookTemplateNeedsFilter =
  'all' | 'none' | 'optional-only' | 'has-required'

export function matchesNotebookTemplateNeeds(
  summary: Pick<
    NotebookTemplateRequirementSummary,
    'parameterCount' | 'requiredCount'
  >,
  filter: NotebookTemplateNeedsFilter,
): boolean {
  if (filter === 'all') return true

  if (filter === 'none') return summary.parameterCount === 0

  if (filter === 'optional-only')
    return summary.parameterCount > 0 && summary.requiredCount === 0

  return summary.requiredCount > 0
}

export interface SheetDefinitionRequirementSummary {
  parameterCount: number
  requiredCount: number
  bindingCount: number
  rowIdentityKind: string
  columnCount: number
  joinCount: number
  writeBackRuleCount: number
}

export function summarizeSheetDefinitionRequirements(
  configuration: SheetDefinitionConfiguration,
): SheetDefinitionRequirementSummary {
  return {
    parameterCount: configuration.parameters.length,
    requiredCount: configuration.parameters.filter(
      (parameter) => parameter.required,
    ).length,
    bindingCount: configuration.bindings.length,
    rowIdentityKind: configuration.rowIdentity.kind,
    columnCount: configuration.columns.length,
    joinCount: configuration.joins.length,
    writeBackRuleCount: configuration.writeBackRules.length,
  }
}

export function sheetDefinitionNeedsLine(
  summary: SheetDefinitionRequirementSummary,
): string {
  const parameterPart =
    summary.parameterCount === 0
      ? 'No parameters'
      : summary.requiredCount > 0
        ? pluralise(summary.requiredCount, 'required', 'required')
        : pluralise(summary.parameterCount, 'optional parameter')

  return `${parameterPart} · ${pluralise(summary.bindingCount, 'binding')} · identity: ${summary.rowIdentityKind}`
}

export function protocolTemplateNeedsLine(options: {
  blockCount: number | undefined
  usageCount: number
  instantiable: boolean
  archived: boolean
}): string {
  const blocks =
    options.blockCount === undefined
      ? 'Blocks unknown'
      : pluralise(options.blockCount, 'block')

  const uses = pluralise(options.usageCount, 'use')

  const readiness = options.archived
    ? 'Archived — cannot be used'
    : options.instantiable
      ? 'Ready — needs a title and target project'
      : 'Not ready — requires active status'

  return `${blocks} · ${uses} · ${readiness}`
}
