import { ModelFieldValueText } from '#/components/models/person-names'
import { t } from '#/copy'
import { z } from 'zod'
import type { ColumnDef, RowData } from '@tanstack/react-table'

import type { DataGridFieldFeatures } from '#/components/data-grid'

import { StatusBadge } from '#/components/scientific/status-badge'
import type { DataClient } from './data-client'
import { DataClientError } from './data-client'
import type { NotebookRecord, RecordWire } from './notebook-data'
import { toRecord } from './notebook-data'
import type { RegistryFilterValue, RegistryQuery } from './registry'
import type {
  ModelFieldDefinition,
  ModelFieldRecordValues,
} from './model-fields'
import { pipelineJsonObjectSchema } from './pipelines/types'
import { modelFieldColumnId } from './model-fields'
import { listByIds } from '#/lib/chunk-ids'

type SampleJson = z.core.util.JSONType

export interface SampleReleaseChecks {
  ruleCount?: unknown
  failedCount?: unknown
}

type SampleJsonObject = { [key: string]: SampleJson }

export interface SampleProperties {
  sampleType?: string
  quantity?: number
  quantityUnit?: string
  storageLocation?: string
  barcode?: string
  lowStockThreshold?: number
  notes?: string

  holdCondition?: string
  holdStartedAt?: string
  holdDurationDays?: number
  holdUntil?: string
  allowedUseExperimentIds?: string[]

  quarantineReason?: string
  quarantinedAt?: string
  disposalReason?: string
  disposedAt?: string
  releasedAt?: string
  releaseChecks?: SampleReleaseChecks
}

export const SAMPLE_PROPERTY_KEYS = [
  'sampleType',
  'quantity',
  'quantityUnit',
  'storageLocation',
  'barcode',
  'lowStockThreshold',
  'notes',
  'holdCondition',
  'holdStartedAt',
  'holdDurationDays',
  'holdUntil',
  'allowedUseExperimentIds',
  'quarantineReason',
  'quarantinedAt',
  'disposalReason',
  'disposedAt',
  'releasedAt',
  'releaseChecks',
] as const

function asString(value: SampleJson): string | null {
  const parsed = z.string().min(1).safeParse(value)

  return parsed.success ? parsed.data : null
}

function asNumber(value: SampleJson): number | null {
  if (value === null || value === '') return null
  const n = Number(value)

  return Number.isFinite(n) ? n : null
}

export function parseSampleProperties(
  properties: SampleJsonObject,
): SampleProperties {
  return {
    sampleType: asString(properties.sampleType) ?? undefined,
    quantity: asNumber(properties.quantity) ?? undefined,
    quantityUnit: asString(properties.quantityUnit) ?? undefined,
    storageLocation: asString(properties.storageLocation) ?? undefined,
    barcode: asString(properties.barcode) ?? undefined,
    lowStockThreshold: asNumber(properties.lowStockThreshold) ?? undefined,
    notes: asString(properties.notes) ?? undefined,
    holdCondition: asString(properties.holdCondition) ?? undefined,
    holdStartedAt: asString(properties.holdStartedAt) ?? undefined,
    holdDurationDays: asNumber(properties.holdDurationDays) ?? undefined,
    holdUntil: asString(properties.holdUntil) ?? undefined,
    allowedUseExperimentIds: asStringArray(properties.allowedUseExperimentIds),
    quarantineReason: asString(properties.quarantineReason) ?? undefined,
    quarantinedAt: asString(properties.quarantinedAt) ?? undefined,
    disposalReason: asString(properties.disposalReason) ?? undefined,
    disposedAt: asString(properties.disposedAt) ?? undefined,
    releasedAt: asString(properties.releasedAt) ?? undefined,
    releaseChecks: asObject(properties.releaseChecks),
  }
}

function asObject(value: SampleJson): SampleJsonObject | undefined {
  if (Array.isArray(value)) return undefined
  const parsed = pipelineJsonObjectSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

function asStringArray(value: SampleJson): string[] | undefined {
  if (!Array.isArray(value)) return undefined

  const out = value.flatMap((item) => {
    const parsed = z.string().min(1).safeParse(item)

    return parsed.success ? [parsed.data] : []
  })

  return out.length > 0 ? out : undefined
}

export interface SampleRecord extends NotebookRecord {
  customFields: ModelFieldRecordValues['customFields']
  sampleType: string | null
  quantity: number | null
  quantityUnit: string | null
  storageLocation: string | null
  barcode: string | null
  lowStockThreshold: number | null
  notes: string | null

  holdCondition: string | null
  holdStartedAt: string | null
  holdDurationDays: number | null
  holdUntil: string | null
  allowedUseExperimentIds: string[] | null
  quarantineReason: string | null
  quarantinedAt: string | null
  disposalReason: string | null
  disposedAt: string | null
  releasedAt: string | null
  releaseChecks: SampleReleaseChecks | null
}

export function toSampleRecord(row: RecordWire): SampleRecord {
  const base = toRecord(row)

  const props = parseSampleProperties(
    pipelineJsonObjectSchema.parse(row.properties ?? {}),
  )

  return {
    ...base,
    customFields: pipelineJsonObjectSchema.parse(row.custom_fields ?? {}),
    sampleType: props.sampleType ?? null,
    quantity: props.quantity ?? null,
    quantityUnit: props.quantityUnit ?? null,
    storageLocation: props.storageLocation ?? null,
    barcode: props.barcode ?? null,
    lowStockThreshold: props.lowStockThreshold ?? null,
    notes: props.notes ?? null,
    holdCondition: props.holdCondition ?? null,
    holdStartedAt: props.holdStartedAt ?? null,
    holdDurationDays: props.holdDurationDays ?? null,
    holdUntil: props.holdUntil ?? null,
    allowedUseExperimentIds: props.allowedUseExperimentIds ?? null,
    quarantineReason: props.quarantineReason ?? null,
    quarantinedAt: props.quarantinedAt ?? null,
    disposalReason: props.disposalReason ?? null,
    disposedAt: props.disposedAt ?? null,
    releasedAt: props.releasedAt ?? null,
    releaseChecks: props.releaseChecks ?? null,
  }
}

export function samplePropertiesPayload(props: SampleProperties) {
  const out: SampleJsonObject = {}

  if (props.sampleType != null) out.sampleType = props.sampleType

  if (props.quantity != null) out.quantity = props.quantity

  if (props.quantityUnit != null) out.quantityUnit = props.quantityUnit

  if (props.storageLocation != null) out.storageLocation = props.storageLocation

  if (props.barcode != null) out.barcode = props.barcode

  if (props.lowStockThreshold != null)
    out.lowStockThreshold = props.lowStockThreshold

  if (props.notes != null) out.notes = props.notes

  if (props.holdCondition != null) out.holdCondition = props.holdCondition

  if (props.holdStartedAt != null) out.holdStartedAt = props.holdStartedAt

  if (props.holdDurationDays != null)
    out.holdDurationDays = props.holdDurationDays

  if (props.holdUntil != null) out.holdUntil = props.holdUntil

  if (props.allowedUseExperimentIds != null)
    out.allowedUseExperimentIds = props.allowedUseExperimentIds

  if (props.quarantineReason != null)
    out.quarantineReason = props.quarantineReason

  if (props.quarantinedAt != null) out.quarantinedAt = props.quarantinedAt

  if (props.disposalReason != null) out.disposalReason = props.disposalReason

  if (props.disposedAt != null) out.disposedAt = props.disposedAt

  if (props.releasedAt != null) out.releasedAt = props.releasedAt

  if (props.releaseChecks != null) {
    const releaseChecks = pipelineJsonObjectSchema.safeParse(
      props.releaseChecks,
    )

    if (releaseChecks.success) out.releaseChecks = releaseChecks.data
  }

  return out
}

export function isLowStock(sample: {
  quantity: number | null
  lowStockThreshold: number | null
}): boolean {
  if (sample.quantity == null || sample.lowStockThreshold == null) return false

  return sample.quantity > 0 && sample.quantity <= sample.lowStockThreshold
}

export interface SampleSummary {
  label: string
  value: number
  hint?: string

  tone?: 'positive' | 'warning' | 'danger' | 'neutral'
}

export function computeSampleSummaries(
  rows: SampleRecord[],
  totalCount: number,
): SampleSummary[] {
  const available = rows.filter((r) => r.status === 'available').length
  const lowStock = rows.filter((r) => isLowStock(r)).length
  const consumed = rows.filter((r) => r.status === 'consumed').length
  const pct = totalCount > 0 ? Math.round((available / totalCount) * 100) : 0

  return [
    {
      label: 'Total samples',
      value: totalCount,
      hint: `${rows.length} on this page`,
      tone: 'neutral',
    },
    {
      label: 'Available',
      value: available,
      hint: `${pct}% of total`,
      tone: 'positive',
    },
    {
      label: 'Low stock',
      value: lowStock,
      hint: lowStock > 0 ? 'Needs attention' : 'All healthy',
      tone: lowStock > 0 ? 'warning' : 'positive',
    },
    {
      label: 'Consumed',
      value: consumed,
      hint: 'On this page',
      tone: 'neutral',
    },
  ]
}

export const SAMPLE_FILTER_IDS = [
  'status',
  'storageLocation',
  'sampleType',
  'barcode',
  'search',
  'archived',
] as const

export const SAMPLE_SORT_FIELDS = new Map([
  ['identifier', 'identifier_sort'],
  ['title', 'title'],
  ['status', 'status'],
  ['updatedAt', 'updated_at'],
  ['createdAt', 'created_at'],
  ['sampleType', 'properties->>sampleType'],
  ['storageLocation', 'properties->>storageLocation'],
  ['barcode', 'properties->>barcode'],
  ['quantity', '(properties->>quantity)::numeric'],
])

const SAMPLE_STATUS_VALUES = [
  'available',
  'reserved',
  'consumed',
  'expired',
  'quarantined',
  'frozen',
  'hold_exceeded',
  'disposed',
] as const

export function sampleStatusOptions(): { value: string; label: string }[] {
  return SAMPLE_STATUS_VALUES.map((value) => ({
    value,
    label: value.charAt(0).toUpperCase() + value.slice(1),
  }))
}

function escapeIlike(value: string): string {
  return encodeURIComponent(value.replace(/[%_*]/g, '')).replace(/%20/g, '+')
}

export function buildSamplesFilter(filters: RegistryFilterValue[]): string[] {
  const clauses: string[] = ['kind=eq.sample', 'deleted_at=is.null']
  let includeArchived = false

  for (const filter of filters) {
    const raw = filter.values[0]
    const value = z.string().catch('').parse(raw).trim()

    if (!value && !z.boolean().safeParse(raw).success) continue

    if (filter.fieldId.startsWith('custom:')) {
      const key = filter.fieldId.slice('custom:'.length)

      if (!/^[a-z][a-z0-9_]{0,62}$/.test(key)) {
        throw new Error(`Unsupported model field: ${key}`)
      }

      if (filter.operator === 'eq') {
        clauses.push(`custom_fields->>${key}=eq.${escapeIlike(String(raw))}`)
      } else if (filter.operator === 'contains') {
        clauses.push(`custom_fields->>${key}=ilike.*${escapeIlike(value)}*`)
      } else {
        throw new Error(`Unsupported model-field filter: ${filter.operator}`)
      }

      continue
    }

    const expected =
      filter.fieldId === 'status' || filter.fieldId === 'archived'
        ? 'eq'
        : 'contains'

    if (filter.operator !== expected)
      throw new Error(
        `Unsupported sample filter: ${filter.fieldId}/${filter.operator}`,
      )

    switch (filter.fieldId) {
      case 'status':
        clauses.push(`status=eq.${value}`)
        break
      case 'storageLocation':
        clauses.push(
          `properties->>storageLocation=ilike.*${escapeIlike(value)}*`,
        )
        break
      case 'sampleType':
        clauses.push(`properties->>sampleType=ilike.*${escapeIlike(value)}*`)
        break
      case 'barcode':
        clauses.push(`properties->>barcode=ilike.*${escapeIlike(value)}*`)
        break
      case 'search': {
        const q = escapeIlike(value)
        clauses.push(
          `(identifier=ilike.*${q}*,title=ilike.*${q}*,properties->>barcode=ilike.*${q}*)`,
        )
        break
      }

      case 'archived':
        if (value === 'included') includeArchived = true
        break
      default:
        throw new Error(`Unsupported sample filter field: ${filter.fieldId}`)
    }
  }

  if (!includeArchived) clauses.push('archived_at=is.null')

  return clauses
}

export function buildSamplesOrder(query: RegistryQuery): string {
  const parts: string[] = []

  for (const group of query.grouping) {
    const field = sampleSortField(group)

    if (field) parts.push(`${field}.asc`)
  }

  for (const sort of query.sorting) {
    const field = sampleSortField(sort.id)

    if (field) parts.push(`${field}.${sort.desc ? 'desc' : 'asc'}`)
  }

  if (parts.length === 0) parts.push('identifier_sort.asc')
  else if (!parts.some((p) => p.startsWith('identifier_sort.'))) {
    parts.push('identifier_sort.asc')
  }

  return `order=${parts.join(',')}`
}

function sampleSortField(id: string): string | undefined {
  if (id.startsWith('custom:')) {
    const key = id.slice('custom:'.length)

    return /^[a-z][a-z0-9_]{0,62}$/.test(key)
      ? `custom_fields->${key}`
      : undefined
  }

  return SAMPLE_SORT_FIELDS.get(id)
}

export function buildSamplesQuery(query: RegistryQuery): string {
  const clauses = buildSamplesFilter(query.filters)
  clauses.push(buildSamplesOrder(query))
  clauses.push(`limit=${query.pageSize}`)
  clauses.push(`offset=${query.pageIndex * query.pageSize}`)
  clauses.push(
    'select=id,workspace_id,project_id,kind,identifier,title,status,tags,structure_version,metadata_version,created_at,updated_at,archived_at,deleted_at,created_by_user_id,updated_by_user_id,properties,custom_fields',
  )

  return `?${clauses.join('&')}`
}

export function buildSamplesCountQuery(query: RegistryQuery): string {
  return `?${buildSamplesFilter(query.filters).join('&')}`
}

export interface SampleEventWire {
  id: string
  workspace_id: string
  record_id: string
  operation: string
  quantity_delta: string | null
  quantity_before: string | null
  quantity_after: string | null
  quantity_unit: string | null
  from_location: string | null
  to_location: string | null
  actor_user_id: string | null
  purpose_record_id: string | null
  notes: string | null
  created_at: string
}

export interface SampleEvent {
  id: string
  recordId: string
  operation: string
  quantityDelta: number | null
  quantityBefore: number | null
  quantityAfter: number | null
  quantityUnit: string | null
  fromLocation: string | null
  toLocation: string | null
  actorUserId: string | null

  purposeRecordId: string | null
  notes: string | null
  createdAt: string
}

export function toSampleEvent(row: SampleEventWire): SampleEvent {
  return {
    id: row.id,
    recordId: row.record_id,
    operation: row.operation,
    quantityDelta:
      row.quantity_delta == null ? null : Number(row.quantity_delta),
    quantityBefore:
      row.quantity_before == null ? null : Number(row.quantity_before),
    quantityAfter:
      row.quantity_after == null ? null : Number(row.quantity_after),
    quantityUnit: row.quantity_unit,
    fromLocation: row.from_location,
    toLocation: row.to_location,
    actorUserId: row.actor_user_id,
    purposeRecordId: row.purpose_record_id ?? null,
    notes: row.notes,
    createdAt: row.created_at,
  }
}

const SAMPLE_RESERVATION_STATES = ['active', 'cancelled', 'fulfilled'] as const

const sampleReservationStateSchema = z.enum(SAMPLE_RESERVATION_STATES)

export type SampleReservationState = (typeof SAMPLE_RESERVATION_STATES)[number]

export interface SampleReservationWire {
  id: string
  workspace_id: string
  sample_record_id: string
  experiment_record_id: string
  quantity: string
  unit: string | null
  planned: boolean
  state: string
  notes: string | null
  created_by_user_id: string | null
  cancelled_by_user_id: string | null
  cancelled_at: string | null
  created_at: string
  updated_at: string
}

export interface SampleReservation {
  id: string
  sampleRecordId: string
  experimentRecordId: string
  quantity: number
  unit: string | null
  planned: boolean
  state: SampleReservationState
  notes: string | null
  createdByUserId: string | null
  cancelledByUserId: string | null
  cancelledAt: string | null
  createdAt: string
  updatedAt: string
}

export function toSampleReservation(
  row: SampleReservationWire,
): SampleReservation {
  return {
    id: row.id,
    sampleRecordId: row.sample_record_id,
    experimentRecordId: row.experiment_record_id,
    quantity: Number(row.quantity),
    unit: row.unit,
    planned: row.planned,
    state: sampleReservationStateSchema.parse(row.state),
    notes: row.notes,
    createdByUserId: row.created_by_user_id,
    cancelledByUserId: row.cancelled_by_user_id,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export interface SampleQuantityBalances {
  sampleRecordId: string
  unit: string | null
  current: number
  used: number
  reserved: number
  free: number
}

function toNumber(value: SampleJson): number {
  const n = Number(value)

  return Number.isFinite(n) ? n : 0
}

export function toSampleQuantityBalances(
  raw: SampleJsonObject,
): SampleQuantityBalances {
  return {
    sampleRecordId: asString(raw.sampleRecordId) ?? '',
    unit: asString(raw.unit),
    current: toNumber(raw.current),
    used: toNumber(raw.used),
    reserved: toNumber(raw.reserved),
    free: toNumber(raw.free),
  }
}

export interface SampleLinkWire {
  id: string
  source_record_id: string
  target_record_id: string | null
  target_kind: string
  target_identifier: string
  link_type: string
  link_metadata?: SampleJsonObject
  created_at: string
}

export interface LinkedExperiment {
  linkId: string
  recordId: string | null
  identifier: string
  title: string | null
  status: string
}

export interface LinkedFile {
  linkId: string
  recordId: string | null
  identifier: string
  displayName: string | null
  byteSize: number | null
  status: string | null
}

export const sampleQueryKeys = {
  page: (query: RegistryQuery) =>
    ['reg-002', 'samples', 'page', query] as const,
  detail: (recordId: string) =>
    ['reg-002', 'samples', 'detail', recordId] as const,
  events: (recordId: string) =>
    ['reg-002', 'samples', 'events', recordId] as const,
  links: (recordId: string) =>
    ['reg-002', 'samples', 'links', recordId] as const,
  reservations: (recordId: string) =>
    ['reg-002', 'samples', 'reservations', recordId] as const,
  balances: (recordId: string) =>
    ['reg-002', 'samples', 'balances', recordId] as const,
  releaseChecks: (recordId: string) =>
    ['reg-002', 'samples', 'release-checks', recordId] as const,
}

export interface SamplePage {
  rows: SampleRecord[]
  totalCount: number
}

export async function fetchSamplesPage(
  client: DataClient,
  query: RegistryQuery,
): Promise<SamplePage> {
  const [rows, totalCount] = await Promise.all([
    client
      .list<RecordWire>('records', buildSamplesQuery(query))
      .then((rs) => rs.map(toSampleRecord)),
    client.count('records', buildSamplesCountQuery(query)),
  ])

  return { rows, totalCount }
}

export async function fetchSample(
  client: DataClient,
  recordId: string,
): Promise<SampleRecord | null> {
  const rows = await client.list<RecordWire>(
    'records',
    `?id=eq.${recordId}&kind=eq.sample&select=id,workspace_id,project_id,kind,identifier,title,status,tags,structure_version,metadata_version,created_at,updated_at,archived_at,deleted_at,created_by_user_id,updated_by_user_id,properties,custom_fields`,
  )

  return rows.length > 0 ? toSampleRecord(rows[0]) : null
}

export async function fetchSampleEvents(
  client: DataClient,
  recordId: string,
): Promise<SampleEvent[]> {
  return client
    .list<SampleEventWire>(
      'sample_events',
      `?record_id=eq.${recordId}&order=created_at.desc`,
    )
    .then((rows) => rows.map(toSampleEvent))
}

export async function fetchSampleReservations(
  client: DataClient,
  recordId: string,
): Promise<SampleReservation[]> {
  return client
    .list<SampleReservationWire>(
      'sample_reservations',
      `?sample_record_id=eq.${recordId}&order=created_at.desc&select=id,workspace_id,sample_record_id,experiment_record_id,quantity,unit,planned,state,notes,created_by_user_id,cancelled_by_user_id,cancelled_at,created_at,updated_at`,
    )
    .then((rows) => rows.map(toSampleReservation))
}

export async function fetchSampleQuantityBalances(
  client: DataClient,
  recordId: string,
): Promise<SampleQuantityBalances> {
  const raw = await client.rpc<SampleJsonObject | null>(
    'sample_quantity_balances',
    { p_record_id: recordId },
  )

  return toSampleQuantityBalances(raw ?? {})
}

export interface SampleLastWithdrawal {
  at: string
  quantity: number
  unit: string | null

  purposeRecordId: string | null

  remaining: number | null
}

export interface SampleVolumeSummary {
  registered: number | null

  current: number | null
  unit: string | null

  used: number | null
  lastWithdrawal: SampleLastWithdrawal | null
}

export function deriveSampleVolumeSummary(
  sample: Pick<SampleRecord, 'quantity' | 'quantityUnit'>,
  events: readonly SampleEvent[],
): SampleVolumeSummary {
  const unit =
    sample.quantityUnit ??
    events.find((event) => event.quantityUnit)?.quantityUnit ??
    null

  const consumes = events.filter((event) => event.operation === 'consume')

  const used = consumes.length
    ? consumes.reduce(
        (total, event) => total + Math.abs(event.quantityDelta ?? 0),
        0,
      )
    : null

  const creates = events.filter((event) => event.operation === 'create')
  const created = creates.at(-1)

  const registered =
    created?.quantityAfter ??
    (sample.quantity != null && used != null ? sample.quantity + used : null)

  const latest = consumes.at(0) ?? null

  const lastWithdrawal: SampleLastWithdrawal | null = latest
    ? {
        at: latest.createdAt,
        quantity: Math.abs(latest.quantityDelta ?? 0),
        unit: latest.quantityUnit ?? unit,
        purposeRecordId: latest.purposeRecordId,
        remaining: latest.quantityAfter,
      }
    : null

  return { registered, current: sample.quantity, unit, used, lastWithdrawal }
}

export interface DerivedSample {
  linkId: string
  recordId: string | null

  parentRecordId: string | null
  identifier: string
  title: string | null
  status: string | null

  relation: string | null

  depth: number
}

const DERIVATION_ORIGIN_LABELS = new Map([
  ['withdraw_sample', 'Derived by withdrawal'],
  ['request_repeat', 'Repeat dilution'],
  ['pool_samples', 'Pooled'],
])

export function derivationRelation(
  metadata: SampleJsonObject | undefined,
): string | null {
  if (!metadata) return null

  const relation = asString(metadata.relation)

  if (relation?.trim()) return relation.trim()

  const origin = asString(metadata.origin)

  return origin === null ? null : (DERIVATION_ORIGIN_LABELS.get(origin) ?? null)
}

export const sampleMeasurementsQueryKey = (recordId: string) =>
  ['ui-port', 'sample-measurements', recordId] as const

export const sampleParentsQueryKey = (recordId: string) =>
  ['ui-port', 'sample-parents', recordId] as const

/** The samples and experiments that link to this sample. */
export async function fetchSampleParentIds(
  client: DataClient,
  sampleRecordId: string,
): Promise<string[]> {
  const links = await client.list<{ source_record_id: string }>(
    'record_links',
    `?target_record_id=eq.${sampleRecordId}&link_type=eq.sample&target_kind=eq.sample&select=source_record_id`,
  )

  return links.map((link) => link.source_record_id)
}

export const sampleDerivedQueryKey = (recordId: string) =>
  ['ui-port', 'sample-derived', recordId] as const

const DERIVED_LINK_SELECT =
  'id,source_record_id,target_record_id,target_kind,target_identifier,link_type,link_metadata,created_at'

async function fetchSampleLinks(
  client: DataClient,
  sourceIds: string[],
): Promise<SampleLinkWire[]> {
  if (sourceIds.length === 0) return []

  const links = await listByIds(sourceIds, (inList) =>
    client.list<SampleLinkWire>(
      'record_links',
      `?source_record_id=in.(${inList})&link_type=eq.sample&target_kind=eq.sample&select=${DERIVED_LINK_SELECT}&order=created_at.asc`,
    ),
  )

  return links.sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export async function fetchSampleDerivedSamples(
  client: DataClient,
  sampleRecordId: string,
): Promise<DerivedSample[]> {
  const direct = await fetchSampleLinks(client, [sampleRecordId])

  if (direct.length === 0) return []

  const directTargets = direct
    .map((link) => link.target_record_id)
    .filter((id): id is string => Boolean(id))

  const nested = await fetchSampleLinks(client, directTargets)

  const links: Array<{ link: SampleLinkWire; depth: number }> = [
    ...direct.map((link) => ({ link, depth: 0 })),
    ...nested.map((link) => ({ link, depth: 1 })),
  ]

  const targetIds = links.flatMap(({ link }) =>
    link.target_record_id ? [link.target_record_id] : [],
  )

  const records = targetIds.length
    ? await listByIds(targetIds, (inList) =>
        client.list<RecordWire>(
          'records',
          `?id=in.(${inList})&select=id,identifier,title,status`,
        ),
      )
    : []

  const byId = new Map(records.map((record) => [record.id, record]))

  return links.map(({ link, depth }) => {
    const record = link.target_record_id
      ? byId.get(link.target_record_id)
      : undefined

    return {
      linkId: link.id,
      recordId: link.target_record_id,
      parentRecordId: link.source_record_id,
      identifier: record?.identifier ?? link.target_identifier,
      title: record?.title ?? null,
      status: record?.status ?? null,
      relation: derivationRelation(link.link_metadata),
      depth,
    }
  })
}

export interface DerivedDisplayEntry {
  identifier: string

  recordId: string | null
  title: string
  relation: string | null
  status: string | null

  depth: number

  count: number
  linkIds: string[]
}

export function groupDerivedSamples(
  samples: readonly DerivedSample[],
): DerivedDisplayEntry[] {
  const direct = samples
    .filter((sample) => sample.depth === 0)
    .sort((a, b) => a.identifier.localeCompare(b.identifier))

  const childrenOf = (recordId: string | null) =>
    samples.filter(
      (sample) => sample.depth === 1 && sample.parentRecordId === recordId,
    )

  const single = (sample: DerivedSample): DerivedDisplayEntry => ({
    identifier: sample.identifier,
    recordId: sample.recordId,
    title: sample.title ?? sample.identifier,
    relation: sample.relation,
    status: sample.status,
    depth: 0,
    count: 1,
    linkIds: [sample.linkId],
  })

  const entries: DerivedDisplayEntry[] = []
  let index = 0

  while (index < direct.length) {
    const run: DerivedSample[] = [direct[index]]

    while (
      index + 1 < direct.length &&
      childrenOf(direct[index].recordId).length === 0 &&
      childrenOf(direct[index + 1].recordId).length === 0 &&
      direct[index + 1].relation === run[0].relation
    ) {
      run.push(direct[index + 1])
      index++
    }

    const first = run[0]
    const last = run[run.length - 1]

    if (run.length > 1) {
      entries.push({
        identifier: `${first.identifier} … ${last.identifier}`,
        recordId: null,
        title: `${first.title ?? first.identifier} … ${last.title ?? last.identifier} (${run.length})`,
        relation: first.relation,
        status: first.status,
        depth: 0,
        count: run.length,
        linkIds: run.map((sample) => sample.linkId),
      })
    } else {
      entries.push(single(first))
    }

    for (const child of childrenOf(first.recordId)) {
      entries.push({
        identifier: child.identifier,
        recordId: child.recordId,
        title: child.title ?? child.identifier,
        relation: child.relation,
        status: child.status,
        depth: 1,
        count: 1,
        linkIds: [child.linkId],
      })
    }

    index++
  }

  return entries
}

export interface SampleMeasurementProvenance {
  kind: 'dataset' | 'integration'
  datasetId: string | null
  datasetDisplayId: string | null
  datasetName: string | null
  rowId: string | null
  fieldId: string | null
  fieldKey: string | null

  sourceId: string | null
  runId: string | null
  runIdentifier: string | null
  instrumentId: string | null
  instrumentName: string | null
}

export interface SampleMeasurement {
  id: string
  measurement: string
  value: number | null
  valueText: string | null
  unit: string | null
  method: string | null
  source: string | null
  result: string | null
  measuredAt: string
  provenance: SampleMeasurementProvenance
}

export async function fetchSampleMeasurements(
  client: DataClient,
  sampleRecordId: string,
): Promise<SampleMeasurement[]> {
  const rows = await client.rpc<SampleMeasurement[] | null>(
    'sample_measurement_provenance',
    { p_sample_record_id: sampleRecordId },
  )

  return rows ?? []
}

export interface SamplePlateResult {
  id: string
  name: string
  value: number | null
  unit: string | null
  method: string | null
  notes: string | null
  measured_at: string
  plate_run_id: string
}

export const samplePlateResultsQueryKey = (recordId: string) =>
  ['sample-plate-results', recordId] as const

export async function fetchSamplePlateResults(
  client: DataClient,
  sampleRecordId: string,
): Promise<SamplePlateResult[]> {
  return client.list<SamplePlateResult>(
    'sample_measurements',
    `?sample_record_id=eq.${encodeURIComponent(sampleRecordId)}&plate_run_id=not.is.null&select=id,name,value,unit,method,notes,measured_at,plate_run_id&order=measured_at.desc&limit=100`,
  )
}

export async function fetchLinkedExperiments(
  client: DataClient,
  sampleRecordId: string,
): Promise<LinkedExperiment[]> {
  const links = await client.list<SampleLinkWire>(
    'record_links',
    `?target_record_id=eq.${sampleRecordId}&link_type=eq.sample&order=created_at.desc`,
  )

  if (links.length === 0) return []

  const sourceIds = links
    .map((l) => l.source_record_id)
    .filter((id): id is string => Boolean(id))

  if (sourceIds.length === 0) {
    return links.map((l) => ({
      linkId: l.id,
      recordId: null,
      identifier: l.target_identifier,
      title: null,
      status: 'unknown',
    }))
  }

  const records = await listByIds(sourceIds, (inList) =>
    client.list<RecordWire>(
      'records',
      `?id=in.(${inList})&select=id,identifier,title,status`,
    ),
  )

  const byId = new Map(records.map((r) => [r.id, r]))

  return links.map((l) => {
    const rec = l.source_record_id ? byId.get(l.source_record_id) : undefined

    return {
      linkId: l.id,
      recordId: l.source_record_id,
      identifier: rec?.identifier ?? l.target_identifier,
      title: rec?.title ?? null,
      status: rec?.status ?? 'unknown',
    }
  })
}

export async function fetchLinkedFiles(
  client: DataClient,
  sampleRecordId: string,
): Promise<LinkedFile[]> {
  const links = await client.list<SampleLinkWire>(
    'record_links',
    `?source_record_id=eq.${sampleRecordId}&link_type=eq.file&order=created_at.desc`,
  )

  if (links.length === 0) return []

  const targetIds = links
    .map((l) => l.target_record_id)
    .filter((id): id is string => Boolean(id))

  if (targetIds.length === 0) {
    return links.map((l) => ({
      linkId: l.id,
      recordId: null,
      identifier: l.target_identifier,
      displayName: null,
      byteSize: null,
      status: null,
    }))
  }

  const [records, fileObjects] = await Promise.all([
    listByIds(targetIds, (inList) =>
      client.list<RecordWire>(
        'records',
        `?id=in.(${inList})&select=id,identifier,status`,
      ),
    ),
    listByIds(targetIds, (inList) =>
      client.list<{
        record_id: string
        display_name: string
        byte_size: string
        status: string
      }>(
        'file_objects',
        `?record_id=in.(${inList})&select=record_id,display_name,byte_size,status`,
      ),
    ),
  ])

  const fileByRecord = new Map(fileObjects.map((f) => [f.record_id, f]))
  const recById = new Map(records.map((r) => [r.id, r]))

  return links.map((l) => {
    const fileId = l.target_record_id
    const file = fileId ? fileByRecord.get(fileId) : undefined
    const rec = fileId ? recById.get(fileId) : undefined

    return {
      linkId: l.id,
      recordId: fileId,
      identifier: rec?.identifier ?? l.target_identifier,
      displayName: file?.display_name ?? null,
      byteSize: file ? Number(file.byte_size) : null,
      status: file?.status ?? rec?.status ?? null,
    }
  })
}

export interface CreateSampleInput {
  projectId: string | null
  title: string
  status?: string
  tags?: string[]
  properties: SampleProperties
  customFields?: ModelFieldRecordValues['customFields']
}

export async function createSample(
  client: DataClient,
  input: CreateSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('create_model_record', {
    p_project_id: input.projectId,
    p_kind: 'sample',
    p_title: input.title,
    p_status: input.status ?? 'available',
    p_tags: input.tags ?? [],
    p_properties: samplePropertiesPayload(input.properties),
    p_custom_fields: input.customFields ?? {},
  })

  return toSampleRecord(row)
}

export interface ReceiveSampleInput {
  recordId: string
  quantity: number
  unit?: string
  location?: string
  notes?: string
  expectedMetadataVersion: number
}

export async function receiveSample(
  client: DataClient,
  input: ReceiveSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('receive_sample', {
    p_record_id: input.recordId,
    p_quantity: input.quantity,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_unit: input.unit ?? null,
    p_location: input.location ?? null,
    p_notes: input.notes ?? null,
  })

  return toSampleRecord(row)
}

export interface ConsumeSampleInput {
  recordId: string
  quantity: number
  notes?: string
  expectedMetadataVersion: number

  experimentId?: string

  purposeRecordId?: string
}

export async function consumeSample(
  client: DataClient,
  input: ConsumeSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('consume_sample', {
    p_record_id: input.recordId,
    p_quantity: input.quantity,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_notes: input.notes ?? null,
    p_experiment_id: input.experimentId ?? null,
    p_purpose_record_id: input.purposeRecordId ?? null,
  })

  return toSampleRecord(row)
}

export interface NewSampleContainerInput {
  title?: string
  barcode?: string
  storageLocation?: string
  sampleType?: string
}

function newContainerWire(input: NewSampleContainerInput) {
  return {
    title: input.title ?? null,
    barcode: input.barcode ?? null,
    storageLocation: input.storageLocation ?? null,
    sampleType: input.sampleType ?? null,
  }
}

export interface WithdrawSampleInput {
  recordId: string
  quantity: number

  purposeExperimentId: string
  unit?: string
  notes?: string
  expectedMetadataVersion: number

  newContainer?: NewSampleContainerInput
}

export interface WithdrawSampleResult {
  sample: SampleRecord

  derivedSampleId: string | null
  derivedSample: SampleRecord | null
}

export async function withdrawSample(
  client: DataClient,
  input: WithdrawSampleInput,
): Promise<WithdrawSampleResult> {
  const result = await client.rpc<{
    sample: RecordWire
    derivedSampleId: string | null
    derivedSample: RecordWire | null
  }>('withdraw_sample', {
    p_record_id: input.recordId,
    p_quantity: input.quantity,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_purpose_experiment_id: input.purposeExperimentId,
    p_unit: input.unit ?? null,
    p_notes: input.notes ?? null,
    p_new_container: input.newContainer
      ? newContainerWire(input.newContainer)
      : null,
  })

  return {
    sample: toSampleRecord(result.sample),
    derivedSampleId: result.derivedSampleId ?? null,
    derivedSample: result.derivedSample
      ? toSampleRecord(result.derivedSample)
      : null,
  }
}

export interface CreateSampleReservationInput {
  recordId: string

  experimentId: string
  quantity: number
  unit?: string

  planned?: boolean
  notes?: string
}

export async function createSampleReservation(
  client: DataClient,
  input: CreateSampleReservationInput,
): Promise<SampleReservation> {
  const row = await client.rpc<SampleReservationWire>(
    'create_sample_reservation',
    {
      p_record_id: input.recordId,
      p_experiment_id: input.experimentId,
      p_quantity: input.quantity,
      p_unit: input.unit ?? null,
      p_planned: input.planned ?? true,
      p_notes: input.notes ?? null,
    },
  )

  return toSampleReservation(row)
}

export interface CancelSampleReservationInput {
  reservationId: string
  notes?: string
}

export async function cancelSampleReservation(
  client: DataClient,
  input: CancelSampleReservationInput,
): Promise<SampleReservation> {
  const row = await client.rpc<SampleReservationWire>(
    'cancel_sample_reservation',
    {
      p_reservation_id: input.reservationId,
      p_notes: input.notes ?? null,
    },
  )

  return toSampleReservation(row)
}

export interface TransferSampleInput {
  recordId: string
  toLocation: string
  notes?: string
  expectedMetadataVersion: number
}

export async function transferSample(
  client: DataClient,
  input: TransferSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('transfer_sample', {
    p_record_id: input.recordId,
    p_to_location: input.toLocation,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_notes: input.notes ?? null,
  })

  return toSampleRecord(row)
}

export interface EditSampleInput {
  recordId: string
  expectedMetadataVersion: number
  title?: string
  properties?: Partial<SampleProperties>
  tags?: string[]
  notes?: string
  customFields?: ModelFieldRecordValues['customFields']
}

export async function editSample(
  client: DataClient,
  input: EditSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('edit_sample', {
    p_record_id: input.recordId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_title: input.title ?? null,
    p_properties: input.properties
      ? samplePropertiesPayload(input.properties)
      : null,
    p_tags: input.tags ?? null,
    p_notes: input.notes ?? null,
    p_custom_fields: input.customFields ?? null,
  })

  return toSampleRecord(row)
}

export interface RecordSampleLabelPrintInput {
  recordId: string
  expectedMetadataVersion: number

  identifier: string
}

export async function recordSampleLabelPrint(
  client: DataClient,
  input: RecordSampleLabelPrintInput,
): Promise<SampleLabelPrintEvent> {
  return client.rpc<SampleLabelPrintEvent>('record_sample_label_print', {
    p_record_id: input.recordId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_note: `Printed label ${input.identifier}`,
  })
}

export interface SampleLabelPrintEvent {
  id: string
  operation: string
  notes: string | null
  created_at: string
}

export interface ArchiveSampleInput {
  recordId: string
  expectedMetadataVersion: number
  notes?: string
}

export async function archiveSample(
  client: DataClient,
  input: ArchiveSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('archive_sample', {
    p_record_id: input.recordId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_notes: input.notes ?? null,
  })

  return toSampleRecord(row)
}

export interface RestoreSampleInput {
  recordId: string
  expectedMetadataVersion: number
  notes?: string
}

export async function restoreSample(
  client: DataClient,
  input: RestoreSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('restore_sample', {
    p_record_id: input.recordId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_notes: input.notes ?? null,
  })

  return toSampleRecord(row)
}

export interface QuarantineSampleInput {
  recordId: string
  expectedMetadataVersion: number

  reason: string
  notes?: string
}

export async function quarantineSample(
  client: DataClient,
  input: QuarantineSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('quarantine_sample', {
    p_record_id: input.recordId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_reason: input.reason,
    p_notes: input.notes ?? null,
  })

  return toSampleRecord(row)
}

export interface DisposeSampleInput {
  recordId: string
  expectedMetadataVersion: number

  reason: string
  notes?: string
}

export async function disposeSample(
  client: DataClient,
  input: DisposeSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('dispose_sample', {
    p_record_id: input.recordId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_reason: input.reason,
    p_notes: input.notes ?? null,
  })

  return toSampleRecord(row)
}

export interface ReleaseSampleInput {
  recordId: string
  expectedMetadataVersion: number
  notes?: string
}

export async function releaseSample(
  client: DataClient,
  input: ReleaseSampleInput,
): Promise<SampleRecord> {
  const row = await client.rpc<RecordWire>('release_sample', {
    p_record_id: input.recordId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_notes: input.notes ?? null,
  })

  return toSampleRecord(row)
}

export interface RegisterSamplesInput {
  projectId: string
  samples: {
    title: string
    sampleType?: string
    quantity?: number
    quantityUnit?: string
    storageLocation?: string
    barcode?: string
  }[]
}

export async function registerSamples(
  client: DataClient,
  input: RegisterSamplesInput,
): Promise<SampleRecord[]> {
  const rows = await client.rpc<RecordWire[]>('register_samples', {
    p_project_id: input.projectId,
    p_samples: input.samples,
  })

  return rows.map(toSampleRecord)
}

export interface AliquotSampleInput {
  recordId: string

  count: number

  quantityEach: number

  purposeExperimentId: string
  unit?: string
  notes?: string
  expectedMetadataVersion: number

  newContainer?: NewSampleContainerInput
}

export interface AliquotSampleResult {
  sample: SampleRecord
  derivedSamples: SampleRecord[]
}

export async function aliquotSample(
  client: DataClient,
  input: AliquotSampleInput,
): Promise<AliquotSampleResult> {
  const result = await client.rpc<{
    sample: RecordWire
    derivedSamples: RecordWire[]
  }>('aliquot_sample', {
    p_record_id: input.recordId,
    p_count: input.count,
    p_quantity_each: input.quantityEach,
    p_purpose_experiment_id: input.purposeExperimentId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_unit: input.unit ?? null,
    p_notes: input.notes ?? null,
    p_new_container: input.newContainer
      ? newContainerWire(input.newContainer)
      : null,
  })

  return {
    sample: toSampleRecord(result.sample),
    derivedSamples: result.derivedSamples.map(toSampleRecord),
  }
}

export interface PoolSource {
  recordId: string

  quantity: number
  expectedMetadataVersion: number
}

export interface PoolSamplesInput {
  sources: PoolSource[]

  purposeExperimentId: string
  unit?: string
  notes?: string

  newContainer?: NewSampleContainerInput
}

export interface PoolSamplesResult {
  pool: SampleRecord

  sources: SampleRecord[]
}

export const POOL_MAX_SAMPLES = 50

export async function poolSamples(
  client: DataClient,
  input: PoolSamplesInput,
): Promise<PoolSamplesResult> {
  const result = await client.rpc<{ pool: RecordWire; sources: RecordWire[] }>(
    'pool_samples',
    {
      p_sources: input.sources.map((source) => ({
        recordId: source.recordId,
        quantity: source.quantity,
        expectedMetadataVersion: source.expectedMetadataVersion,
      })),
      p_purpose_experiment_id: input.purposeExperimentId,
      p_unit: input.unit ?? null,
      p_notes: input.notes ?? null,
      p_new_container: input.newContainer
        ? newContainerWire(input.newContainer)
        : null,
    },
  )

  return {
    pool: toSampleRecord(result.pool),
    sources: result.sources.map(toSampleRecord),
  }
}

export interface SampleReleaseCheck {
  key: string
  label: string
  kind: string
  passed: boolean
  detail: string | null
}

const sampleReleaseCheckSchema = z.object({
  key: z.string().optional(),
  label: z.string().optional(),
  kind: z.string().optional(),
  passed: z.boolean().optional(),
  detail: z.string().nullable().optional(),
})

export interface SampleReleaseCheckStatus {
  passed: boolean
  ruleCount: number
  failedCount: number
  checks: SampleReleaseCheck[]
}

export async function fetchSampleReleaseCheckStatus(
  client: DataClient,
  recordId: string,
): Promise<SampleReleaseCheckStatus> {
  const raw = await client.rpc<SampleJsonObject | null>(
    'sample_release_check_status',
    { p_record_id: recordId },
  )

  const checks = z.array(sampleReleaseCheckSchema).catch([]).parse(raw?.checks)
  const ruleCount = asNumber(raw?.ruleCount ?? checks.length)
  const failedCount = asNumber(raw?.failedCount ?? 0)

  return {
    passed: raw?.passed === true,
    ruleCount: ruleCount ?? checks.length,
    failedCount: failedCount ?? 0,
    checks: checks.map((check) => ({
      key: check.key ?? '',
      label: check.label ?? check.key ?? 'Check',
      kind: check.kind ?? '',
      passed: check.passed === true,
      detail: check.detail ? check.detail : null,
    })),
  }
}

export function releaseFailedChecks<Cause>(error: Cause): string[] | null {
  if (!(error instanceof DataClientError)) return null
  const match = /release checks failed:\s*(\[.*\])/s.exec(error.message)

  if (!match) return null

  try {
    const labels: unknown = JSON.parse(match[1])

    if (!Array.isArray(labels)) return null
    const names = labels.map((label) => String(label)).filter(Boolean)

    return names.length ? names : null
  } catch {
    return null
  }
}

export function describeSampleError<Cause>(error: Cause): string {
  if (error instanceof DataClientError) {
    switch (error.code) {
      case 'SB006':
        return t('library.samples.errors.insufficientQuantityForThisOperation')
      case 'SB007':
        return t('library.samples.errors.theSampleIsAlreadyAt')
      case 'SB008':
        return t('library.samples.errors.aLocationIsRequiredFor')
      case 'SB009':
        return t('library.samples.errors.thatRecordIsNotA')
      // The data proxy sends some codes as categories (src/lib/errors.ts).
      case 'SB004':
      case 'invalid_transition':
        return t('library.samples.errors.thisOperationIsNotAllowed')
      case 'SB001':
      case 'stale_version':
        return t('library.samples.errors.thisSampleWasEditedBy')
      case 'SB093': {
        const failed = releaseFailedChecks(error)

        if (failed)
          return t('library.samples.errors.releaseChecksFailed', {
            checks: failed.join(', '),
          })

        return t('library.samples.errors.theReleaseQuarantineOrDisposal')
      }

      case '42501':
      case 'permission_denied':
        return t('library.samples.errors.youDoNotHaveAccess')
      default:
        return error.message
    }
  }

  return t('library.samples.errors.couldNotCompleteTheSample')
}

export function sampleColumns<T extends SampleRecord & RowData>(
  modelFields: ModelFieldDefinition[] = [],
): ColumnDef<DataGridFieldFeatures, T, unknown>[] {
  const columns: ColumnDef<DataGridFieldFeatures, T, unknown>[] = [
    {
      accessorKey: 'identifier',
      header: 'Sample ID',
      enableHiding: false,
      cell: ({ row }) => (
        <span className="font-medium text-primary">
          {row.original.identifier}
        </span>
      ),
    },
    { accessorKey: 'title', header: 'Title' },
    {
      id: 'sampleType',
      header: 'Type',
      accessorFn: (row) => row.sampleType,
      cell: ({ row }) =>
        row.original.sampleType ? (
          <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-micro font-medium leading-tight text-primary-text">
            {row.original.sampleType}
          </span>
        ) : (
          <span className="text-fg-muted">—</span>
        ),
    },
    {
      id: 'quantity',
      header: 'Quantity',
      accessorFn: (row) => row.quantity,
      meta: { dataGridFormat: { kind: 'scientific' } },
      cell: ({ row }) => {
        const q = row.original.quantity
        const unit = row.original.quantityUnit

        if (q == null) return <span className="text-fg-muted">—</span>

        return (
          <span className="tabular-nums">
            {q}
            {unit ? <span className="ml-0.5 text-fg-muted">{unit}</span> : null}
          </span>
        )
      },
    },
    {
      id: 'storageLocation',
      header: 'Storage',
      accessorFn: (row) => row.storageLocation,
      cell: ({ row }) => (
        <span
          className="inline-block max-w-[14rem] truncate align-middle text-fg-muted"
          title={row.original.storageLocation ?? undefined}
        >
          {row.original.storageLocation ?? '—'}
        </span>
      ),
    },
    {
      id: 'barcode',
      header: 'Barcode',
      accessorFn: (row) => row.barcode,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <StatusBadge status={row.original.status} domain="sample" size="sm" />
      ),
    },
    {
      id: 'updatedAt',
      header: 'Updated',
      accessorKey: 'updatedAt',
      meta: { dataGridFormat: { kind: 'date' } },
    },
  ]

  for (const definition of modelFields) {
    columns.push({
      id: modelFieldColumnId(definition.fieldName),
      header: definition.label,
      accessorFn: (row) => row.customFields[definition.fieldName],
      cell: ({ row }) => (
        <ModelFieldValueText
          field={definition}
          value={row.original.customFields[definition.fieldName]}
        />
      ),
      meta:
        definition.logicalType === 'integer' ||
        definition.logicalType === 'decimal'
          ? { dataGridFormat: { kind: 'scientific' } }
          : undefined,
    })
  }

  return columns
}
