import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { toJson } from '#/lib/json'

import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import type { DataClient } from '#/lib/data-client'
import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'

export const qualityKeys = {
  all: ['quality'] as const,
  limits: (kind: string) => ['quality', 'limits', kind] as const,
  recordResults: (recordId: string) =>
    ['quality', 'results', 'record', recordId] as const,
  kindResults: (kind: string) => ['quality', 'results', 'kind', kind] as const,
  incidentModels: ['quality', 'incident-models'] as const,
  incidents: (keys: readonly string[]) =>
    ['quality', 'incidents', ...keys] as const,
  holds: ['quality', 'holds'] as const,
  holdCounts: ['quality', 'hold-counts'] as const,
  rules: ['quality', 'rules'] as const,
  due: ['quality', 'due'] as const,
  recordHold: (recordId: string) =>
    ['quality', 'record-hold', recordId] as const,
}

export function messageOf<Cause>(error: Cause, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export interface QualityOptions {
  specLimits: boolean
  retention: boolean
}

export function useQualityOptions(
  workspaceId: string | undefined,
): QualityOptions {
  const general = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
    enabled: Boolean(workspaceId),
  })

  return {
    specLimits: general.data?.specLimitsEnabled ?? false,
    retention: general.data?.retentionEnabled ?? false,
  }
}

export type SpecVerdict = 'pass' | 'alert' | 'fail'

export interface SpecLimits {
  lowerLimit: number | null
  upperLimit: number | null
  alertLower: number | null
  alertUpper: number | null
}

export const NO_LIMITS: SpecLimits = {
  lowerLimit: null,
  upperLimit: null,
  alertLower: null,
  alertUpper: null,
}

export function specVerdict(
  value: number | null | undefined,
  limits: SpecLimits,
): SpecVerdict | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null
  const { lowerLimit, upperLimit, alertLower, alertUpper } = limits

  if (
    (lowerLimit !== null && value < lowerLimit) ||
    (upperLimit !== null && value > upperLimit)
  ) {
    return 'fail'
  }

  if (
    (alertLower !== null && value < alertLower) ||
    (alertUpper !== null && value > alertUpper)
  ) {
    return 'alert'
  }

  return 'pass'
}

export function describeLimits(limits: SpecLimits): string {
  const { lowerLimit: lo, upperLimit: hi } = limits

  if (lo !== null && hi !== null)
    return t('quality.limits.rangeBetween', {
      low: String(lo),
      high: String(hi),
    })

  if (lo !== null) return t('quality.limits.rangeAtLeast', { low: String(lo) })

  if (hi !== null) return t('quality.limits.rangeAtMost', { high: String(hi) })

  return ''
}

export function limitsProblem(limits: SpecLimits): string | null {
  const {
    lowerLimit: lo,
    upperLimit: hi,
    alertLower: al,
    alertUpper: ah,
  } = limits

  const none = lo === null && hi === null && al === null && ah === null

  if (none) return null

  if (lo === null && hi === null) return 'needsLimit'

  if (lo !== null && hi !== null && lo > hi) return 'order'

  if (al !== null && lo !== null && al < lo) return 'alertOutside'

  if (ah !== null && hi !== null && ah > hi) return 'alertOutside'

  if (al !== null && ah !== null && al > ah) return 'order'

  return null
}

export function parseLimit(text: string): number | null {
  const trimmed = text.trim()

  if (trimmed === '') return null
  const n = Number(trimmed)

  return Number.isFinite(n) ? n : null
}

interface LimitsWire {
  field_name: string
  lower_limit: number | null
  upper_limit: number | null
  alert_lower: number | null
  alert_upper: number | null
  note: string | null
}

export interface FieldLimits extends SpecLimits {
  fieldName: string
  note: string | null
}

const toNumber = (value: number | null | undefined): number | null =>
  value ?? null

export async function fetchFieldLimits(
  client: DataClient,
  kind: string,
): Promise<FieldLimits[]> {
  const rows = await client.list<LimitsWire>(
    'field_spec_limits',
    `?kind=eq.${encodeURIComponent(kind)}&select=field_name,lower_limit,upper_limit,alert_lower,alert_upper,note`,
  )

  return rows.map((row) => ({
    fieldName: row.field_name,
    lowerLimit: toNumber(row.lower_limit),
    upperLimit: toNumber(row.upper_limit),
    alertLower: toNumber(row.alert_lower),
    alertUpper: toNumber(row.alert_upper),
    note: row.note,
  }))
}

export async function saveFieldLimits(
  client: DataClient,
  kind: string,
  fieldName: string,
  limits: SpecLimits,
  note?: string | null,
): Promise<void> {
  await client.rpc('set_field_spec_limits', {
    p_kind: kind,
    p_field_name: fieldName,
    p_lower: limits.lowerLimit,
    p_upper: limits.upperLimit,
    p_alert_lower: limits.alertLower,
    p_alert_upper: limits.alertUpper,
    p_note: note ?? null,
  })
}

export interface SpecResult {
  recordId: string
  fieldName: string
  value: number
  verdict: SpecVerdict
}

interface ResultWire {
  record_id: string
  field_name: string
  value: number | string
  verdict: SpecVerdict
}

const toResult = (row: ResultWire): SpecResult => ({
  recordId: row.record_id,
  fieldName: row.field_name,
  value: Number(row.value),
  verdict: row.verdict,
})

export async function fetchRecordResults(
  client: DataClient,
  recordId: string,
): Promise<SpecResult[]> {
  const rows = await client.list<ResultWire>(
    'record_spec_results',
    `?record_id=eq.${recordId}&select=record_id,field_name,value,verdict`,
  )

  return rows.map(toResult)
}

export async function fetchKindResults(
  client: DataClient,
  kind: string,
): Promise<SpecResult[]> {
  const rows = await client.list<ResultWire>(
    'record_spec_results',
    `?kind=eq.${encodeURIComponent(kind)}&select=record_id,field_name,value,verdict&limit=5000`,
  )

  return rows.map(toResult)
}

export function worstVerdict(
  results: readonly { verdict: SpecVerdict }[],
): SpecVerdict | null {
  if (results.some((r) => r.verdict === 'fail')) return 'fail'

  if (results.some((r) => r.verdict === 'alert')) return 'alert'

  return results.length ? 'pass' : null
}

export interface IncidentModel {
  key: string
  name: string
  identifier_prefix: string
}

export interface IncidentEntry {
  id: string
  identifier: string
  title: string
  kind: string
  status: string

  custom_fields: Record<string, z.core.util.JSONType> | null
  created_at: string
  updated_at?: string | null
  created_by_user_id?: string | null
  archived_at: string | null
}

export async function fetchIncidentModels(
  client: DataClient,
): Promise<IncidentModel[]> {
  const logs = await client.list<{ model_key: string }>(
    'model_incident_logs',
    '?select=model_key',
  )

  if (logs.length === 0) return []
  const list = logs.map((l) => encodeURIComponent(l.model_key)).join(',')

  return client.list<IncidentModel>(
    'record_models',
    `?key=in.(${list})&select=key,name,identifier_prefix&order=name.asc`,
  )
}

export async function fetchIncidents(
  client: DataClient,
  kinds: readonly string[],
): Promise<IncidentEntry[]> {
  if (kinds.length === 0) return []
  const list = kinds.map((k) => encodeURIComponent(k)).join(',')

  return client.list<IncidentEntry>(
    'records',
    `?kind=in.(${list})&deleted_at=is.null&order=created_at.desc&limit=5000&select=id,identifier,title,kind,status,custom_fields,created_at,updated_at,created_by_user_id,archived_at`,
  )
}

export async function setModelIncidentLog(
  client: DataClient,
  modelKey: string,
  enabled: boolean,
): Promise<void> {
  await client.rpc('set_model_incident_log', {
    p_model_key: modelKey,
    p_enabled: enabled,
  })
}

export interface StarterModelField {
  field_name: string
  label: string
  logical_type?: 'text' | 'date' | 'category' | 'integer' | 'decimal'
  section?: string
  show_in_list?: boolean
  options?: { key: string; label: string }[]
}

export interface StarterModel {
  key: string
  name: string
  prefix: string
  description: string
  fields: StarterModelField[]
}

export const STARTER_INCIDENT_MODEL: StarterModel = {
  key: 'incident',
  name: 'Incident',
  prefix: 'INC',
  description: 'Incidents, deviations, near misses and complaints.',
  fields: [
    {
      field_name: 'kind',
      label: 'Type',
      logical_type: 'category',
      show_in_list: true,
      options: [
        { key: 'incident', label: 'Incident' },
        { key: 'deviation', label: 'Deviation' },
        { key: 'near_miss', label: 'Near miss' },
        { key: 'complaint', label: 'Complaint' },
      ],
    },
    {
      field_name: 'severity',
      label: 'Severity',
      logical_type: 'category',
      show_in_list: true,
      options: [
        { key: 'minor', label: 'Minor' },
        { key: 'major', label: 'Major' },
        { key: 'critical', label: 'Critical' },
      ],
    },
    {
      field_name: 'stage',
      label: 'Stage',
      logical_type: 'category',
      show_in_list: true,
      options: [
        { key: 'open', label: 'Open' },
        { key: 'investigating', label: 'Investigating' },
        { key: 'action_due', label: 'Action due' },
        { key: 'closed', label: 'Closed' },
      ],
    },
    { field_name: 'occurred_on', label: 'Happened on', logical_type: 'date' },
    { field_name: 'what_happened', label: 'What happened' },
    { field_name: 'immediate_action', label: 'What was done straight away' },
    { field_name: 'root_cause', label: 'Root cause' },
    { field_name: 'corrective_action', label: 'Corrective action' },
    {
      field_name: 'action_due_on',
      label: 'Action due by',
      logical_type: 'date',
    },
    { field_name: 'closed_on', label: 'Closed on', logical_type: 'date' },
  ],
}

const jsonFields = z.array(z.json())

function fieldsPayload(fields: StarterModelField[]) {
  return jsonFields.parse(toJson(fields))
}

export async function createStarterModel(
  client: DataClient,
  starter: StarterModel,
  options: { incidentLog: boolean },
): Promise<void> {
  await client.rpc('create_starter_model', {
    p_key: starter.key,
    p_name: starter.name,
    p_prefix: starter.prefix,
    p_description: starter.description,
    p_fields: fieldsPayload(starter.fields),
    p_incident_log: options.incidentLog,
  })
}

const readableScalars = z.union([
  z.number().transform((value) => String(value)),
  z.string().transform(readableText),
])

function readableText(text: string): string {
  const trimmed = text.trim()

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10)

  if (/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(trimmed)) {
    const words = trimmed.replace(/_/g, ' ')

    return words.charAt(0).toUpperCase() + words.slice(1)
  }

  return trimmed
}

export function readableValue<Value>(raw: Value): string {
  const parsed = readableScalars.safeParse(raw)

  return parsed.success ? parsed.data : ''
}

/** Shown on its own, where the lab's incident record has the field. */
export function incidentSeverity(entry: IncidentEntry): string {
  const word = readableValue(entry.custom_fields?.severity)

  return word.charAt(0).toUpperCase() + word.slice(1)
}

export function incidentSummary(entry: IncidentEntry): string {
  return Object.entries(entry.custom_fields ?? {})
    .flatMap(([key, value]) =>
      key === 'severity' ? [] : [readableValue(value)],
    )
    .filter((v) => v !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(v))
    .slice(0, 3)
    .join(' · ')
}

export interface LegalHold {
  id: string
  name: string
  reason: string | null
  project_id: string | null
  kind: string | null
  created_at: string
  released_at: string | null
  release_note: string | null
}

export async function fetchLegalHolds(
  client: DataClient,
): Promise<LegalHold[]> {
  return client.list<LegalHold>(
    'legal_holds',
    '?select=id,name,reason,project_id,kind,created_at,released_at,release_note&order=created_at.desc',
  )
}

export async function fetchHoldCounts(
  client: DataClient,
): Promise<Map<string, number>> {
  const rows = await client.rpc<
    { hold_id: string; records: number | string }[]
  >('legal_hold_counts', {})

  return new Map(rows.map((r) => [r.hold_id, Number(r.records)]))
}

export async function createLegalHold(
  client: DataClient,
  input: {
    name: string
    reason: string
    projectId: string | null
    kind: string | null
  },
): Promise<void> {
  await client.rpc('create_legal_hold', {
    p_name: input.name,
    p_reason: input.reason || null,
    p_project_id: input.projectId,
    p_kind: input.kind,
    p_record_ids: [],
  })
}

export async function releaseLegalHold(
  client: DataClient,
  holdId: string,
  note: string,
): Promise<void> {
  await client.rpc('release_legal_hold', {
    p_hold_id: holdId,
    p_note: note || null,
  })
}

export async function addRecordsToLegalHold(
  client: DataClient,
  holdId: string,
  recordIds: string[],
): Promise<number> {
  return client.rpc<number>('add_records_to_legal_hold', {
    p_hold_id: holdId,
    p_record_ids: recordIds,
  })
}

export async function isRecordOnHold(
  client: DataClient,
  recordId: string,
): Promise<boolean> {
  const held = await client.rpc<boolean | null>('is_record_on_hold', {
    p_record_id: recordId,
  })

  return held === true
}

export interface RetentionRule {
  id: string
  kind: string
  keep_months: number
  note: string | null
}

export async function fetchRetentionRules(
  client: DataClient,
): Promise<RetentionRule[]> {
  return client.list<RetentionRule>(
    'retention_rules',
    '?select=id,kind,keep_months,note&order=kind.asc',
  )
}

export async function saveRetentionRule(
  client: DataClient,
  kind: string,
  keepMonths: number | null,
  note: string,
): Promise<void> {
  await client.rpc('set_retention_rule', {
    p_kind: kind,
    p_keep_months: keepMonths,
    p_note: note || null,
  })
}

export interface DueRecord {
  record_id: string
  identifier: string
  title: string
  kind: string
  last_changed: string
  keep_months: number
  due_since: string
}

export async function fetchDueRecords(
  client: DataClient,
): Promise<DueRecord[]> {
  return client.rpc<DueRecord[]>('retention_due', {})
}

export async function applyRetention(client: DataClient): Promise<number> {
  return Number(await client.rpc<number>('apply_retention', {}))
}

export function keepTimeLabel(months: number): string {
  return months % 12 === 0
    ? t('quality.retention.rules.years', { count: months / 12 })
    : t('quality.retention.rules.monthsCount', { count: months })
}

export interface RecordQuality {
  results: SpecResult[]
  limitsByField: Map<string, FieldLimits>
  onHold: boolean
}

export function useRecordQuality(
  workspaceId: string | undefined,
  modelKey: string,
  recordId: string,
): RecordQuality {
  const options = useQualityOptions(workspaceId)

  const results = useQuery({
    queryKey: qualityKeys.recordResults(recordId),
    queryFn: () => fetchRecordResults(notebookDataClient, recordId),
    enabled: options.specLimits,
  })

  const limits = useQuery({
    queryKey: qualityKeys.limits(modelKey),
    queryFn: () => fetchFieldLimits(notebookDataClient, modelKey),
    enabled: options.specLimits,
  })

  const hold = useQuery({
    queryKey: qualityKeys.recordHold(recordId),
    queryFn: () => isRecordOnHold(notebookDataClient, recordId),
    staleTime: 30_000,
  })

  return {
    results: options.specLimits ? (results.data ?? []) : [],
    limitsByField: new Map(
      (limits.data ?? []).map((l) => [l.fieldName, l] as const),
    ),
    onHold: hold.data === true,
  }
}
