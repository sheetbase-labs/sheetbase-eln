import type { ContractRule } from './types'
import { isFieldRule } from './rules'

export interface ContractFieldRef {
  key: string
  logicalType: string
  unit?: string | null
}

export type ContractImpactReason = 'removed' | 'not_number' | 'unit_changed'

export interface ContractImpact {
  rule: ContractRule
  reason: ContractImpactReason
}

const NUMBER_TYPES = new Set(['integer', 'decimal'])

export function contractImpact(
  rules: readonly ContractRule[],
  next: readonly ContractFieldRef[],
): ContractImpact[] {
  const byKey = new Map(next.map((field) => [field.key, field]))
  const out: ContractImpact[] = []

  for (const rule of rules) {
    if (!isFieldRule(rule.kind) || !rule.field) continue
    const field = byKey.get(rule.field)

    if (!field) {
      out.push({ rule, reason: 'removed' })
      continue
    }

    if (rule.kind === 'range' && !NUMBER_TYPES.has(field.logicalType)) {
      out.push({ rule, reason: 'not_number' })
      continue
    }

    if (rule.kind === 'units') {
      const allowed = new Set(rule.units ?? [])

      if (!field.unit || !allowed.has(field.unit)) {
        out.push({ rule, reason: 'unit_changed' })
      }
    }
  }

  return out
}
