export const NO_CODE_KINDS = [
  'filter',
  'join',
  'calculate',
  'check_ranges',
  'flag',
] as const

export type NoCodeKind = (typeof NO_CODE_KINDS)[number]

export function isNoCodeKind(kind: string): kind is NoCodeKind {
  return NO_CODE_KINDS.some((known) => known === kind)
}

export const CONDITION_OPERATORS = [
  'eq',
  'neq',
  'lt',
  'lte',
  'gt',
  'gte',
  'contains',
  'starts_with',
  'is_empty',
  'is_not_empty',
] as const

export type ConditionOperator = (typeof CONDITION_OPERATORS)[number]

export const NUMERIC_OPERATORS: readonly ConditionOperator[] = [
  'lt',
  'lte',
  'gt',
  'gte',
]

export const VALUELESS_OPERATORS: readonly ConditionOperator[] = [
  'is_empty',
  'is_not_empty',
]

export interface Condition {
  column: string
  op: ConditionOperator

  value?: string

  text?: boolean
}

export interface FilterForm {
  match: 'all' | 'any'
  conditions: Condition[]
}

export interface JoinForm {
  with: string
  type: 'inner' | 'left'
  keys: Array<{ left: string; right: string }>

  bring: string[]
}

export const FORMULA_OPERATORS = ['+', '-', '*', '/'] as const

export type FormulaOperator = (typeof FORMULA_OPERATORS)[number]

export interface FormulaTerm {
  op?: FormulaOperator
  column?: string
  number?: number
}

export interface CalculateForm {
  column: string
  terms: FormulaTerm[]

  places: number | null

  unit?: string
}

export interface Range {
  column: string
  min?: number
  max?: number
}

export interface CheckRangesForm {
  ranges: Range[]

  keep: 'all' | 'outside'
}

export interface FlagForm {
  column: string
  match: 'all' | 'any'
  conditions: Condition[]
}

export interface NoCodeForms {
  filter: FilterForm
  join: JoinForm
  calculate: CalculateForm
  check_ranges: CheckRangesForm
  flag: FlagForm
}

export type NoCodeForm = NoCodeForms[NoCodeKind]

export const OUT_OF_RANGE_COLUMN = 'out_of_range'

export const MAX_CONDITIONS = 20
export const MAX_TERMS = 12
export const MAX_RANGES = 20
