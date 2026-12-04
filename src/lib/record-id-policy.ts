import {
  KIND_PREFIX,
  identifierPattern,
  isScientificRecordKind,
} from './scientific-records'

export const RECORD_ID_POLICY_OWNER = 'api.create_model_record' as const

export type RecordIdPolicyMode = 'generated'

export interface RecordIdPolicy {
  mode: RecordIdPolicyMode
  format: 'PREFIX-YYYY-NNNN'
  uniqueness: 'project'
  owner: typeof RECORD_ID_POLICY_OWNER
}

export const CURRENT_RECORD_ID_POLICY: RecordIdPolicy = {
  mode: 'generated',
  format: 'PREFIX-YYYY-NNNN',
  uniqueness: 'project',
  owner: RECORD_ID_POLICY_OWNER,
}

export const RECORD_KIND_PREFIX = new Map<string, string>([
  ['experiment', 'EXP'],
  ['protocol_template', 'PRT'],
  ['report', 'RPT'],
  ['sample', KIND_PREFIX.sample],
  ['material', KIND_PREFIX.material],
  ['file', 'FILE'],
  ['notebook_template', 'NBK'],
])

export function recordIdPattern(kind: string): RegExp | null {
  if (isScientificRecordKind(kind)) {
    return identifierPattern(kind)
  }

  const prefix = RECORD_KIND_PREFIX.get(kind)

  if (!prefix) return null

  return new RegExp(`^${prefix}-\\d{3,}$`)
}

export function isGeneratedRecordId(kind: string, identifier: string): boolean {
  const pattern = recordIdPattern(kind)

  return pattern ? pattern.test(identifier) : false
}

export function assertSheetUsesModelRecordIds(): RecordIdPolicy {
  return CURRENT_RECORD_ID_POLICY
}
