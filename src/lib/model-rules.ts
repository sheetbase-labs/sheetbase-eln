import { z } from 'zod'
import { toJson } from '#/lib/json'

import type { DataClient } from '#/lib/data-client'
import { pipelineJsonObjectSchema } from './pipelines/types'

export type ModelRuleEffect = 'flag_block_submit' | 'warn' | 'block'

export type ModelRuleOperand =
  string | number | boolean | null | readonly ModelRuleOperand[]

export type ModelFieldValue = string | number | boolean | null | undefined

export type ModelFieldValues = Record<string, ModelFieldValue>

export interface ModelRuleLeafCondition {
  field: string
  op?:
    | 'eq'
    | 'neq'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'in'
    | 'not_in'
    | 'is_null'
    | 'not_null'
    | 'matches'
  value?: ModelRuleOperand
}

export type ModelRuleCondition =
  | Record<string, never>
  | ModelRuleLeafCondition
  | { all: ModelRuleCondition[] }
  | { any: ModelRuleCondition[] }
  | { not: ModelRuleCondition }

export interface ModelRule {
  id: string
  workspaceId: string
  modelKey: string
  name: string

  fieldKeys: string[]
  condition: ModelRuleCondition
  effect: ModelRuleEffect
  message: string
  createdAt: string
  updatedAt: string
}

export interface ModelRuleMatch {
  ruleId: string
  effect: ModelRuleEffect
  message: string
}

export interface ModelRecordValidation {
  blocked: boolean
  blockSubmit: boolean
  warnings: ModelRuleMatch[]
  blocks: ModelRuleMatch[]
  submitBlocks: ModelRuleMatch[]
}

interface ModelRuleWire {
  id: string
  workspace_id: string
  model_key: string
  name: string
  field_keys: string[]
  condition: ModelRuleCondition
  effect: ModelRuleEffect
  message: string
  created_at: string
  updated_at: string
}

function fromWire(row: ModelRuleWire): ModelRule {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    modelKey: row.model_key,
    name: row.name,
    fieldKeys: row.field_keys,
    condition: row.condition,
    effect: row.effect,
    message: row.message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function fetchModelRules(
  client: DataClient,
  modelKey?: string,
): Promise<ModelRule[]> {
  const filter = modelKey
    ? `?model_key=eq.${encodeURIComponent(modelKey)}&`
    : '?'

  const rows = await client.list<ModelRuleWire>(
    'model_rules',
    `${filter}order=model_key.asc,created_at.asc,id.asc`,
  )

  return rows.map(fromWire)
}

export interface CreateModelRuleInput {
  workspaceId: string
  modelKey: string
  name: string
  fieldKeys: string[]
  condition: ModelRuleCondition
  effect: ModelRuleEffect
  message: string
}

export async function createModelRule(
  client: DataClient,
  input: CreateModelRuleInput,
): Promise<ModelRule> {
  const row = await client.rpc<ModelRuleWire>('create_model_rule', {
    p_workspace_id: input.workspaceId,
    p_model_key: input.modelKey,
    p_name: input.name,
    p_field_keys: input.fieldKeys,
    p_condition: pipelineJsonObjectSchema.parse(toJson(input.condition)),
    p_effect: input.effect,
    p_message: input.message,
  })

  return fromWire(row)
}

export interface UpdateModelRulePatch {
  name?: string
  fieldKeys?: string[]
  condition?: ModelRuleCondition
  effect?: ModelRuleEffect
  message?: string
}

export async function updateModelRule(
  client: DataClient,
  ruleId: string,
  patch: UpdateModelRulePatch,
): Promise<ModelRule> {
  const row = await client.rpc<ModelRuleWire>('update_model_rule', {
    p_rule_id: ruleId,
    p_patch: pipelineJsonObjectSchema.parse(
      Object.fromEntries(
        Object.entries(patch).filter(([, value]) => value !== undefined),
      ),
    ),
  })

  return fromWire(row)
}

export function removeModelRule(
  client: DataClient,
  ruleId: string,
): Promise<void> {
  return client.rpc<void>('remove_model_rule', { p_rule_id: ruleId })
}

export function fetchModelRecordValidation(
  client: DataClient,
  recordId: string,
): Promise<ModelRecordValidation> {
  return client.rpc<ModelRecordValidation>('model_record_validation', {
    p_record_id: recordId,
  })
}

const numericOperand = z.number()
const textualOperand = z.string()

type ComparisonOperand = ModelRuleOperand | undefined

function isNullish(value: ModelFieldValue): value is null | undefined | 'null' {
  return value === null || value === undefined || value === 'null'
}

function asNumber(value: ComparisonOperand): number | null {
  const numeric = numericOperand.safeParse(value)

  if (numeric.success)
    return Number.isFinite(numeric.data) ? numeric.data : null

  const textual = textualOperand.safeParse(value)

  if (!textual.success || textual.data.trim() === '') return null

  const parsed = Number(textual.data)

  return Number.isFinite(parsed) ? parsed : null
}

function looseEquals(
  left: ComparisonOperand,
  right: ComparisonOperand,
): boolean {
  const leftNumber = asNumber(left)
  const rightNumber = asNumber(right)

  if (leftNumber !== null && rightNumber !== null)
    return leftNumber === rightNumber

  return String(left) === String(right)
}

function inList(value: ComparisonOperand, list: ComparisonOperand): boolean {
  if (!Array.isArray(list)) return false

  return list.some((entry) => looseEquals(value, entry))
}

function isNotCondition(
  condition: ModelRuleCondition,
): condition is { not: ModelRuleCondition } {
  return 'not' in condition
}

function isAllCondition(
  condition: ModelRuleCondition,
): condition is { all: ModelRuleCondition[] } {
  return 'all' in condition
}

function isAnyCondition(
  condition: ModelRuleCondition,
): condition is { any: ModelRuleCondition[] } {
  return 'any' in condition
}

function leafCondition(condition: ModelRuleCondition): ModelRuleLeafCondition {
  // SAFETY: the empty condition returned true and `not`/`all`/`any` returned above, so the only remaining non-empty shape is the leaf, whose members are then read with their own null handling.
  return condition as ModelRuleLeafCondition
}

export function modelRuleConditionMatches(
  condition: ModelRuleCondition | null | undefined,
  values: ModelFieldValues,
): boolean {
  if (!condition) return true

  if (Object.keys(condition).length === 0) return true

  if (isNotCondition(condition))
    return !modelRuleConditionMatches(condition.not, values)

  if (isAllCondition(condition)) {
    return condition.all.every((entry) =>
      modelRuleConditionMatches(entry, values),
    )
  }

  if (isAnyCondition(condition)) {
    return condition.any.some((entry) =>
      modelRuleConditionMatches(entry, values),
    )
  }

  const leaf = leafCondition(condition)
  const op = leaf.op ?? 'eq'
  const value = values[leaf.field]

  if (op === 'is_null') return isNullish(value)

  if (op === 'not_null') return !isNullish(value)

  if (isNullish(value)) return false

  switch (op) {
    case 'eq':
      return looseEquals(value, leaf.value)
    case 'neq':
      return !looseEquals(value, leaf.value)
    case 'in':
      return inList(value, leaf.value)
    case 'not_in':
      return !inList(value, leaf.value)
    case 'matches': {
      const pattern = textualOperand.safeParse(leaf.value)

      return pattern.success
        ? new RegExp(pattern.data).test(String(value))
        : false
    }

    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const left = asNumber(value)
      const right = asNumber(leaf.value)

      if (left !== null && right !== null) {
        return op === 'gt'
          ? left > right
          : op === 'gte'
            ? left >= right
            : op === 'lt'
              ? left < right
              : left <= right
      }

      const a = String(value)
      const b = String(leaf.value)

      return op === 'gt'
        ? a > b
        : op === 'gte'
          ? a >= b
          : op === 'lt'
            ? a < b
            : a <= b
    }

    default:
      return false
  }
}

export function evaluateModelRules(
  rules: ModelRule[],
  values: ModelFieldValues,
): ModelRecordValidation {
  const matches: ModelRuleMatch[] = []

  for (const rule of rules) {
    if (!modelRuleConditionMatches(rule.condition, values)) continue

    matches.push({
      ruleId: rule.id,
      effect: rule.effect,
      message: rule.message,
    })
  }

  const byEffect = (effect: ModelRuleEffect) =>
    matches.filter((match) => match.effect === effect)

  return {
    blocked: byEffect('block').length > 0,
    blockSubmit: matches.some(
      (match) =>
        match.effect === 'block' || match.effect === 'flag_block_submit',
    ),
    warnings: byEffect('warn'),
    blocks: byEffect('block'),
    submitBlocks: byEffect('flag_block_submit'),
  }
}
