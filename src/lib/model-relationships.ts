import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { createDataClient } from '#/lib/data-client'
import { relationshipLabel } from '#/lib/lineage-data'

export const modelRelationshipsDataClient = createDataClient()

export function useModelRelationshipRules(
  sourceModelKey: string | null | undefined,
  options: { client?: DataClient; enabled?: boolean } = {},
) {
  const { client = modelRelationshipsDataClient, enabled = true } = options

  const rulesQuery = useQuery({
    queryKey:
      sourceModelKey != null
        ? modelRelationshipQueryKeys.rulesFor(sourceModelKey)
        : modelRelationshipQueryKeys.rules,
    queryFn: () => fetchModelRelationshipRules(client, sourceModelKey ?? ''),
    enabled: enabled && sourceModelKey != null && sourceModelKey !== '',
    staleTime: 60_000,
  })

  return { rules: rulesQuery.data ?? [], isLoading: rulesQuery.isLoading }
}

export function useRelationshipTypeLabels(
  sourceModelKey: string | null | undefined,
  options: { client?: DataClient; enabled?: boolean } = {},
): Record<string, string> | undefined {
  const { rules } = useModelRelationshipRules(sourceModelKey, options)

  if (sourceModelKey == null || sourceModelKey === '') return undefined
  const labels = relationshipTypeLabels(rules)

  return Object.keys(labels).length > 0 ? labels : undefined
}

export const MODEL_LINK_TYPES = [
  'sample',
  'protocol',
  'dataset',
  'material',
  'analysis',
  'file',
  'general',
  'template',
] as const

export type ModelLinkType = (typeof MODEL_LINK_TYPES)[number]

export function isModelLinkType(value: string): value is ModelLinkType {
  return MODEL_LINK_TYPES.some((linkType) => linkType === value)
}

export interface ModelRelationshipRule {
  id: string
  sourceModelKey: string
  linkType: string
  targetModelKey: string
  minLinks: number

  maxLinks: number | null

  label: string | null
}

interface ModelRelationshipRuleWire {
  id: string
  workspace_id?: string
  source_model_key: string
  link_type: string
  target_model_key: string
  min_links: number
  max_links: number | null
  label: string | null
}

export function toModelRelationshipRule(
  row: ModelRelationshipRuleWire,
): ModelRelationshipRule {
  return {
    id: row.id,
    sourceModelKey: row.source_model_key,
    linkType: row.link_type,
    targetModelKey: row.target_model_key,
    minLinks: row.min_links,
    maxLinks: row.max_links,
    label: row.label,
  }
}

export const modelRelationshipQueryKeys = {
  rules: ['model-relationship-rules'] as const,
  rulesFor: (sourceModelKey: string) =>
    ['model-relationship-rules', sourceModelKey] as const,
}

export async function fetchModelRelationshipRules(
  client: DataClient,
  sourceModelKey?: string,
): Promise<ModelRelationshipRule[]> {
  const filter = sourceModelKey
    ? `?source_model_key=eq.${encodeURIComponent(sourceModelKey)}&order=link_type.asc,target_model_key.asc`
    : '?order=source_model_key.asc,link_type.asc,target_model_key.asc'

  const rows = await client.list<ModelRelationshipRuleWire>(
    'model_relationship_rules',
    filter,
  )

  return rows.map(toModelRelationshipRule)
}

export interface ConfigureModelRelationshipRuleInput {
  workspaceId: string
  sourceModelKey: string
  linkType: string
  targetModelKey: string
  minLinks?: number
  maxLinks?: number | null
  label?: string | null
}

export function configureModelRelationshipRule(
  client: DataClient,
  input: ConfigureModelRelationshipRuleInput,
): Promise<void> {
  return client.rpc<void>('configure_model_relationship_rule', {
    p_workspace_id: input.workspaceId,
    p_source_model_key: input.sourceModelKey,
    p_link_type: input.linkType,
    p_target_model_key: input.targetModelKey,
    p_min_links: input.minLinks ?? 0,
    p_max_links: input.maxLinks ?? null,
    p_label: input.label ?? null,
  })
}

export function removeModelRelationshipRule(
  client: DataClient,
  ruleId: string,
): Promise<void> {
  return client.rpc<void>('remove_model_relationship_rule', {
    p_rule_id: ruleId,
  })
}

export function rulesForLinkType(
  rules: readonly ModelRelationshipRule[],
  sourceModelKey: string,
  linkType: string,
): ModelRelationshipRule[] {
  return rules.filter(
    (rule) =>
      rule.sourceModelKey === sourceModelKey && rule.linkType === linkType,
  )
}

export function rulesForSourceModel(
  rules: readonly ModelRelationshipRule[],
  sourceModelKey: string,
): ModelRelationshipRule[] {
  return rules.filter((rule) => rule.sourceModelKey === sourceModelKey)
}

export function isLinkAllowed(
  rules: readonly ModelRelationshipRule[],
  edge: { sourceModelKey: string; linkType: string; targetModelKey: string },
): boolean {
  const declared = rulesForSourceModel(rules, edge.sourceModelKey)

  if (declared.length === 0) return true

  return declared.some(
    (rule) =>
      rule.linkType === edge.linkType &&
      rule.targetModelKey === edge.targetModelKey,
  )
}

export function allowedTargetModels(
  rules: readonly ModelRelationshipRule[],
  sourceModelKey: string,
  linkType: string,
): string[] | null {
  if (rulesForSourceModel(rules, sourceModelKey).length === 0) return null

  return rulesForLinkType(rules, sourceModelKey, linkType).map(
    (rule) => rule.targetModelKey,
  )
}

export function allowedLinkTypes(
  rules: readonly ModelRelationshipRule[],
  sourceModelKey: string,
): string[] | null {
  const declared = rulesForSourceModel(rules, sourceModelKey)

  if (declared.length === 0) return null

  return [...new Set(declared.map((rule) => rule.linkType))]
}

export function isReferenceTargetAllowed(
  rules: readonly ModelRelationshipRule[],
  sourceModelKey: string,
  targetModelKey: string,
): boolean {
  const declared = rulesForSourceModel(rules, sourceModelKey)

  if (declared.length === 0) return true

  return declared.some((rule) => rule.targetModelKey === targetModelKey)
}

export interface CountableLink {
  linkType: string

  targetKind: string
}

export function linkTargetModelKey(
  link: Pick<CountableLink, 'targetKind'>,
  recordKindToModelKey?: Readonly<Record<string, string>>,
): string {
  return recordKindToModelKey?.[link.targetKind] ?? link.targetKind
}

export function countLinksForRule(
  links: readonly CountableLink[],
  rule: Pick<ModelRelationshipRule, 'linkType' | 'targetModelKey'>,
  recordKindToModelKey?: Readonly<Record<string, string>>,
): number {
  return links.filter(
    (link) =>
      link.linkType === rule.linkType &&
      linkTargetModelKey(link, recordKindToModelKey) === rule.targetModelKey,
  ).length
}

export interface ModelRelationshipStatus {
  count: number
  minSatisfied: boolean

  remaining: number | null
  atMaximum: boolean
}

export function relationshipRuleStatus(
  rule: Pick<ModelRelationshipRule, 'minLinks' | 'maxLinks'>,
  count: number,
): ModelRelationshipStatus {
  return {
    count,
    minSatisfied: count >= rule.minLinks,
    remaining:
      rule.maxLinks === null ? null : Math.max(0, rule.maxLinks - count),
    atMaximum: rule.maxLinks !== null && count >= rule.maxLinks,
  }
}

export function relationshipTypeLabels(
  rules: readonly Pick<ModelRelationshipRule, 'linkType' | 'label'>[],
) {
  const labels: Record<string, string> = {}

  for (const rule of rules) {
    if (rule.label && !(rule.linkType in labels)) {
      labels[rule.linkType] = rule.label
    }
  }

  return labels
}

export function resolveRelationshipLabel(
  linkType: string,
  rules?: readonly Pick<ModelRelationshipRule, 'linkType' | 'label'>[],
): string {
  if (rules) {
    const declared = rules.find(
      (rule) => rule.linkType === linkType && rule.label,
    )

    if (declared?.label) return declared.label
  }

  return relationshipLabel(linkType)
}

const REJECTION = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
})

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A caught throw is untyped by definition; REJECTION decides what it is and every other shape reads as no code and no message.
function rejectionOf(error: unknown): { code?: string; message?: string } {
  const parsed = REJECTION.safeParse(error)

  return parsed.success ? parsed.data : {}
}

export function isRelationshipNotAllowedError(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A caught throw is untyped by definition; rejectionOf reads only its code and message.
  error: unknown,
): boolean {
  const rejection = rejectionOf(error)

  if (rejection.code === 'SB080') return true

  return /not allowed for model|target model is not recognised/i.test(
    rejection.message ?? '',
  )
}

export function isRelationshipCardinalityError(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A caught throw is untyped by definition; rejectionOf reads only its code and message.
  error: unknown,
): boolean {
  const rejection = rejectionOf(error)

  if (rejection.code === 'SB081') return true

  return /exceeds the maximum/i.test(rejection.message ?? '')
}

export const RELATIONSHIP_NOT_ALLOWED_MESSAGE =
  'This Model does not accept that kind of link.'

export const RELATIONSHIP_CARDINALITY_MESSAGE =
  'This record already has the maximum number of links of that kind.'

export interface PendingRelationshipDeclaration {
  sourceModelKey: string
  linkType: string
  targetModelKey: string
  minLinks: number
  maxLinks: number | null
}

export function ruleDeclarationGuidance(
  pending: PendingRelationshipDeclaration,
  existingSourceRules: number,
): string[] {
  const guidance: string[] = []

  if (existingSourceRules === 0) {
    guidance.push(
      `This first declaration closes the world for model “${pending.sourceModelKey}”: from now on only declared (link type, target model) pairs are accepted at link creation, and anything else is rejected.`,
    )
  }

  if (pending.maxLinks !== null) {
    guidance.push(
      `Links beyond the maximum of ${pending.maxLinks} are rejected when created. Existing over-maximum links stay readable but cannot be recreated once removed — review them before tightening.`,
    )
  }

  if (pending.minLinks > 0) {
    guidance.push(
      `The minimum of ${pending.minLinks} is completeness metadata for readers; it is never enforced when links are created, so under-linked records need a steward pass, not a migration.`,
    )
  }

  guidance.push(
    'Declaring a rule never rewrites existing links or local working state; it only changes which future links are accepted.',
  )

  return guidance
}

export function ruleRemovalGuidance(
  rule: Pick<
    ModelRelationshipRule,
    'sourceModelKey' | 'linkType' | 'targetModelKey'
  >,
  remainingForLinkType: number,
  remainingForSource: number,
): string[] {
  if (remainingForSource === 0) {
    return [
      `Removing this last declaration restores unrestricted links for model “${rule.sourceModelKey}”: every link type is accepted again. Existing links are unaffected.`,
    ]
  }

  if (remainingForLinkType === 0) {
    return [
      `Removing this declaration re-opens “${rule.linkType}” links for model “${rule.sourceModelKey}”: that type no longer requires a declared target. Existing links are unaffected.`,
    ]
  }

  return [
    `Other declarations still constrain “${rule.linkType}” links for model “${rule.sourceModelKey}”. Existing links are unaffected.`,
  ]
}
