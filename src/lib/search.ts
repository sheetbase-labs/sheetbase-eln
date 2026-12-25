import { recordKindName } from '#/lib/record-kind-names'
import { t } from '#/copy'
import { z } from 'zod'
import type { DataClient } from '#/lib/data-client'
import type { ModelFieldRecordValues } from '#/lib/model-fields'
import type { NotebookBlock } from '#/lib/notebook-data'
import { richTextToPlainText } from '#/lib/blocks'
import type { RichTextPayload } from '#/lib/blocks'
import { searchResultDestination } from '#/lib/navigation'
import { andFilters, decodeFilter, filterToRpc } from '#/lib/search-filter'
import type { FilterParam, SearchSort } from '#/lib/search-filter'
import type { GroupNode } from '@sheetbase-labs/sheetbase-shared'
import { now as appNow } from '#/lib/clock'
import { toJson, toJsonObject } from '#/lib/json'

export interface SearchResultWire {
  result_type: string
  record_id: string
  kind: string
  identifier: string
  title: string
  status: string
  project_id: string | null
  archived: boolean
  created_by_user_id: string
  created_at: string
  updated_at: string
  matched_context: string
  matched_field: string
  rank: string
  deep_link: string
  total_count: string

  parent_title?: string | null

  fields?: ModelFieldRecordValues['customFields'] | null

  matched_block_id?: string | null

  matched_file_name?: string | null
}

export type SearchResultType =
  | 'record'
  | 'file'
  | 'dataset'
  | 'sheet'
  | 'template'
  | 'comment'
  | 'project'
  | 'pipeline'
  | 'analysis'
  | 'dataset_row'
  | 'sheet_row'
  | 'instrument'
  | 'instrument_run'
  | 'booking'
  | 'storage_location'
  | 'client'
  | 'deviation'
  | 'plate_design'
  | 'parser'
  | 'person'
  | 'shipment'

export const SEARCH_RESULT_TYPES = [
  'record',
  'file',
  'dataset',
  'sheet',
  'template',
  'comment',
  'project',
  'pipeline',
  'analysis',
  'dataset_row',
  'sheet_row',
  'instrument',
  'instrument_run',
  'booking',
  'storage_location',
  'client',
  'deviation',
  'plate_design',
  'parser',
  'person',
  'shipment',
] as const

export type MatchedField =
  | 'title'
  | 'identifier'
  | 'kind'
  | 'status'
  | 'tags'
  | 'block_text'
  | 'comment_body'
  | 'file_metadata'
  | 'properties'
  | 'relationship'
  | 'description'
  | 'cell_value'
  | 'file_contents'
  | 'embedded_file'

export interface SearchResult {
  resultType: SearchResultType

  recordId: string
  kind: string
  identifier: string
  title: string
  status: string
  projectId: string | null
  archived: boolean
  createdByUserId: string
  createdAt: string
  updatedAt: string
  matchedContext: string
  matchedField: SearchResultWire['matched_field']
  rank: number
  deepLink: string
  totalCount: number

  parentTitle: string

  fields: NonNullable<SearchResultWire['fields']>

  matchedBlockId: string | null

  matchedFileName: string
}

export type RpcSearchResult = SearchResult & { resultType: SearchResultType }

export interface SearchFilters {
  query: string
  projectId?: string
  kind?: string
  status?: string
  ownerId?: string
  dateFrom?: string
  dateTo?: string
  limit?: number
  offset?: number

  resultType?: SearchResultTypeFilter

  includeArchived?: boolean

  filter?: GroupNode
  sort?: SearchSort
}

export type SearchResultTypeFilter = (typeof SEARCH_RESULT_TYPES)[number]

export const SEARCHABLE_KINDS = [
  'experiment',
  'protocol_template',
  'report',
  'sample',
  'material',
  'file',
  'notebook_template',
  'study',
] as const

export type SearchableKind = (typeof SEARCHABLE_KINDS)[number]

export function toSearchResult(row: SearchResultWire): RpcSearchResult {
  const resultType =
    SEARCH_RESULT_TYPES.find((type) => type === row.result_type) ?? 'record'

  return {
    resultType,
    recordId: row.record_id,
    kind: row.kind,
    identifier: row.identifier,
    title: row.title,
    status: row.status,
    projectId: row.project_id,
    archived: Boolean(row.archived),
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    matchedContext: row.matched_context,
    matchedField: row.matched_field,
    rank: Number(row.rank),
    deepLink: withBlockAnchor(
      searchResultDestination(resultType, row.record_id, row.deep_link),
      row.matched_block_id,
    ),
    totalCount: Number(row.total_count),
    parentTitle: row.parent_title ?? '',
    fields: row.fields ?? {},
    matchedBlockId: row.matched_block_id ?? null,
    matchedFileName: row.matched_file_name ?? '',
  }
}

function withBlockAnchor(link: string, blockId: string | null | undefined) {
  return blockId && !link.includes('#') ? `${link}#block-${blockId}` : link
}

type SearchRpcArgs = {
  p_query: string
  p_limit: number
  p_offset: number
  p_project_id?: SearchFilters['projectId']
  p_kind?: SearchFilters['kind']
  p_status?: SearchFilters['status']
  p_owner_id?: SearchFilters['ownerId']
  p_date_from?: SearchFilters['dateFrom']
  p_date_to?: SearchFilters['dateTo']
  p_result_type?: SearchFilters['resultType']
  p_include_archived?: SearchFilters['includeArchived']
  p_filter?: ReturnType<typeof filterToRpc>
  p_sort?: SearchFilters['sort']
}

export function buildSearchRpcArgs(filters: SearchFilters): SearchRpcArgs {
  const args: SearchRpcArgs = {
    p_query: filters.query.trim(),
    p_limit: filters.limit ?? 20,
    p_offset: filters.offset ?? 0,
  }

  if (filters.projectId) args.p_project_id = filters.projectId

  if (filters.kind) args.p_kind = filters.kind

  if (filters.status) args.p_status = filters.status

  if (filters.ownerId) args.p_owner_id = filters.ownerId

  if (filters.dateFrom) args.p_date_from = filters.dateFrom

  if (filters.dateTo) args.p_date_to = filters.dateTo

  if (filters.resultType) args.p_result_type = filters.resultType

  if (filters.includeArchived !== undefined)
    args.p_include_archived = filters.includeArchived
  const filter = filterToRpc(filters.filter)

  if (filter) args.p_filter = filter

  if (filters.sort && filters.sort !== 'relevance') args.p_sort = filters.sort

  return args
}

export const SEARCH_RESULT_GROUPS = [
  'Samples',
  'Sheet and dataset rows',
  'Notebook text and comments',
  'Records',
  'Projects',
  'Pipelines',
  'Analyses',
  'Files',
  'Templates',
  'Instruments',
  'Bookings',
  'Storage',
  'People',
  'Clients',
  'Deviations',
  'Plate designs',
  'Parsers',
  'Shipments',
] as const

export type SearchResultGroup = (typeof SEARCH_RESULT_GROUPS)[number]

export function searchResultGroupLabel(group: SearchResultGroup): string {
  switch (group) {
    case 'Samples':
      return t('projects.search.groupSamples')
    case 'Sheet and dataset rows':
      return t('projects.search.groupSheetAndDatasetRows')
    case 'Notebook text and comments':
      return t('projects.search.groupNotebookTextAndComments')
    case 'Records':
      return t('projects.search.groupRecords')
    case 'Projects':
      return t('projects.search.groupProjects')
    case 'Pipelines':
      return t('projects.search.groupPipelines')
    case 'Analyses':
      return t('projects.search.groupAnalyses')
    case 'Files':
      return t('projects.search.groupFiles')
    case 'Templates':
      return t('projects.search.groupTemplates')
    case 'Instruments':
      return t('projects.search.groupInstruments')
    case 'Bookings':
      return t('projects.search.groupBookings')
    case 'Storage':
      return t('projects.search.groupStorage')
    case 'People':
      return t('projects.search.groupPeople')
    case 'Clients':
      return t('projects.search.groupClients')
    case 'Deviations':
      return t('projects.search.groupDeviations')
    case 'Plate designs':
      return t('projects.search.groupPlateDesigns')
    case 'Parsers':
      return t('projects.search.groupParsers')
    case 'Shipments':
      return t('projects.search.groupShipments')
  }
}

export function searchResultGroup(
  result: Pick<SearchResult, 'resultType' | 'kind' | 'matchedField'>,
): SearchResultGroup {
  if (result.resultType === 'project') return 'Projects'

  if (result.resultType === 'pipeline') return 'Pipelines'

  if (result.resultType === 'analysis') return 'Analyses'

  if (result.resultType === 'file') return 'Files'

  if (result.resultType === 'template') return 'Templates'

  if (
    result.resultType === 'dataset' ||
    result.resultType === 'sheet' ||
    result.resultType === 'dataset_row' ||
    result.resultType === 'sheet_row'
  )
    return 'Sheet and dataset rows'

  switch (result.resultType) {
    case 'instrument':
    case 'instrument_run':
      return 'Instruments'
    case 'booking':
      return 'Bookings'
    case 'storage_location':
      return 'Storage'
    case 'person':
      return 'People'
    case 'client':
      return 'Clients'
    case 'deviation':
      return 'Deviations'
    case 'plate_design':
      return 'Plate designs'
    case 'parser':
      return 'Parsers'
    case 'shipment':
      return 'Shipments'
  }

  if (
    result.resultType === 'comment' ||
    result.matchedField === 'block_text' ||
    result.matchedField === 'embedded_file' ||
    result.matchedField === 'comment_body'
  )
    return 'Notebook text and comments'

  if (result.kind === 'sample') return 'Samples'

  return 'Records'
}

export interface SearchResultGroupBucket {
  group: SearchResultGroup

  results: SearchResult[]

  total: number
}

export function groupSearchResults(
  results: SearchResult[],
  maxPerGroup?: number,
): SearchResultGroupBucket[] {
  const buckets = new Map<SearchResultGroup, SearchResult[]>()

  for (const result of results) {
    const group = searchResultGroup(result)
    const list = buckets.get(group)

    if (list) list.push(result)
    else buckets.set(group, [result])
  }

  return SEARCH_RESULT_GROUPS.flatMap((group) => {
    const list = buckets.get(group)

    if (!list) return []

    const limit =
      maxPerGroup && maxPerGroup > 0
        ? Math.min(maxPerGroup, list.length)
        : list.length

    return [{ group, results: list.slice(0, limit), total: list.length }]
  })
}

export const SEARCH_SCOPE_ALL = 'all'

export function filterBySearchScope(
  results: SearchResult[],
  projectId?: string | null,
): SearchResult[] {
  if (!projectId) return results

  return results.filter((result) => result.projectId === projectId)
}

export function searchResultNewTabUrl(
  deepLink: string,
  origin: string,
): string {
  try {
    return new URL(deepLink, origin).toString()
  } catch {
    return deepLink
  }
}

export interface SearchContextAction {
  id: string
  label: string

  to: string

  search?: Record<string, string | number | boolean>
}

export function searchActionHref(action: SearchContextAction): string {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(action.search ?? {})) {
    params.set(key, String(value))
  }

  const query = params.toString()

  return query ? `${action.to}?${query}` : action.to
}

export function contextualSearchActions(
  results: SearchResult[],
): SearchContextAction[] {
  const actions: SearchContextAction[] = []
  const seen = new Set<string>()

  for (const result of results) {
    if (result.resultType !== 'record' || result.kind !== 'sample') continue
    const id = `register-sample-${result.identifier}`

    if (seen.has(id)) continue
    seen.add(id)
    actions.push({
      id,
      label: t('projects.search.registerSampleFrom', {
        identifier: result.identifier,
      }),
      to: '/samples',
      search: { new: true },
    })
  }

  return actions
}

export const SEARCH_PAGE_SIZE = 20

export interface SearchUrlFilterInput {
  q?: string

  type?: string[]

  project?: string[]
  updated?: 'any' | '7d'

  owner?: string

  from?: string

  to?: string
  archived?: boolean

  filter?: GroupNode
  sort?: SearchSort
}

const GROUP_OBJECT_TYPES = new Map<string, string[]>([
  ['Instruments', ['instrument', 'instrument_run']],
  ['Bookings', ['booking']],
  ['Storage', ['storage_location']],
  ['People', ['person']],
  ['Clients', ['client']],
  ['Deviations', ['deviation']],
  ['Plate designs', ['plate_design']],
  ['Parsers', ['parser']],
  ['Shipments', ['shipment']],
])

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function parseSearchDay<Value>(value: Value): string | undefined {
  const day = z.string().safeParse(value)

  if (!day.success || !DAY_PATTERN.test(day.data)) return undefined
  const ms = Date.parse(`${day.data}T00:00:00Z`)

  if (Number.isNaN(ms)) return undefined

  return new Date(ms).toISOString().slice(0, 10) === day.data
    ? day.data
    : undefined
}

function dayBoundary(day: string, endOfDay: boolean): string {
  return `${day}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
}

function updatedDateFrom(
  updated: SearchUrlFilterInput['updated'],
): string | undefined {
  if (updated !== '7d') return undefined
  const from = appNow()
  from.setUTCHours(0, 0, 0, 0)
  from.setUTCDate(from.getUTCDate() - 7)

  return from.toISOString()
}

export function urlFiltersToSearchFilters(
  input: SearchUrlFilterInput,
  offset: number,
  limit = SEARCH_PAGE_SIZE,
): SearchFilters {
  const filters: SearchFilters = {
    query: input.q ?? '',
    limit,
    offset,
  }

  const project = input.project ?? []
  const type = input.type ?? []

  if (project.length === 1) filters.projectId = project[0]

  if (type.length === 1) {
    switch (type[0]) {
      case 'Files':
        filters.resultType = 'file'
        break
      case 'Templates':
        filters.resultType = 'template'
        break
      case 'Records':
        filters.resultType = 'record'
        break
      case 'Samples':
        filters.kind = 'sample'
        break
      default: {
        const objects = GROUP_OBJECT_TYPES.get(type[0])

        if (objects)
          filters.filter = andFilters(input.filter, {
            type: 'group',
            id: 'facet',
            combinator: 'AND',
            children: [
              {
                type: 'condition',
                id: 'facet-type',
                field: 'type',
                operator: 'in',
                value: objects,
              },
            ],
          })
        break
      }
    }
  }

  if (input.filter && !filters.filter) filters.filter = input.filter

  if (input.sort) filters.sort = input.sort

  const day = parseSearchDay(input.from)

  const dateFrom = day
    ? dayBoundary(day, false)
    : updatedDateFrom(input.updated)

  if (dateFrom) filters.dateFrom = dateFrom
  const lastDay = parseSearchDay(input.to)

  if (lastDay) filters.dateTo = dayBoundary(lastDay, true)

  if (input.owner) filters.ownerId = input.owner

  filters.includeArchived = input.archived === true

  return filters
}

export function filterSearchResults(
  results: SearchResult[],
  input: SearchUrlFilterInput,
): SearchResult[] {
  const type = new Set(input.type)
  const project = new Set(input.project)
  const fromDay = parseSearchDay(input.from)
  const toDay = parseSearchDay(input.to)

  const dateFrom = fromDay
    ? dayBoundary(fromDay, false)
    : updatedDateFrom(input.updated)

  const dateFromMs = dateFrom ? Date.parse(dateFrom) : undefined
  const dateToMs = toDay ? Date.parse(dayBoundary(toDay, true)) : undefined

  return results.filter((result) => {
    if (input.owner && result.createdByUserId !== input.owner) return false

    if (type.size && !type.has(searchResultGroup(result))) return false

    if (project.size && (!result.projectId || !project.has(result.projectId)))
      return false

    if (dateFromMs !== undefined) {
      const updated = Date.parse(result.updatedAt)

      if (!Number.isNaN(updated) && updated < dateFromMs) return false
    }

    if (dateToMs !== undefined) {
      const updated = Date.parse(result.updatedAt)

      if (!Number.isNaN(updated) && updated > dateToMs) return false
    }

    return true
  })
}

export function searchResultDeepLink(
  resultType: SearchResultType,
  recordId: string,
  ownerScopedLink?: string,
): string {
  return searchResultDestination(resultType, recordId, ownerScopedLink)
}

export interface ContextSegment {
  text: string
  highlighted: boolean
}

export function parseMatchedContext(context: string): ContextSegment[] {
  if (!context) return []
  const segments: ContextSegment[] = []
  const regex = /<b>([\s\S]*?)<\/b>/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(context)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: context.slice(lastIndex, match.index),
        highlighted: false,
      })
    }

    segments.push({ text: match[1], highlighted: true })
    lastIndex = regex.lastIndex
  }

  if (lastIndex < context.length) {
    segments.push({
      text: context.slice(lastIndex),
      highlighted: false,
    })
  }

  return segments
}

export const MATCHED_FIELD_LABELS: Record<MatchedField, string> = {
  title: t('projects.search.matchedInTitle'),
  identifier: t('projects.search.matchedInIdentifier'),
  kind: t('projects.search.matchedInType'),
  status: t('projects.search.matchedInStatus'),
  tags: t('projects.search.matchedInTags'),
  block_text: t('projects.search.matchedInNotebookText'),
  comment_body: t('projects.search.matchedInComment'),
  file_metadata: t('projects.search.matchedInFileMetadata'),
  properties: t('projects.search.matchedInProperties'),
  relationship: t('projects.search.matchedInRelationship'),
  description: t('projects.search.matchedInDescription'),
  cell_value: t('projects.search.matchedInCellValue'),
  file_contents: t('projects.search.matchedInFileContents'),
  embedded_file: t('projects.search.matchedInEmbeddedFile'),
}

export function matchedFieldLabel(field: string): string {
  return (
    Object.entries(MATCHED_FIELD_LABELS).find(([key]) => key === field)?.[1] ??
    t('projects.search.matched')
  )
}

export function extractBlockText(
  type: string,
  payload: NotebookBlock['payload'] | null,
): string {
  switch (type) {
    case 'rich_text':
      try {
        // SAFETY: Canonical notebook prose supplies RichTextPayload; extraction deliberately trusts it, including H1 text, rather than revalidating. Malformed input retains the existing empty-text catch.
        return richTextToPlainText(payload as RichTextPayload)
      } catch {
        return ''
      }

    case 'checklist':
      return extractFromArrayField(payload, 'items', ['text'])
    case 'callout':
      return extractStringField(payload, 'text')
    case 'conclusion':
      return [
        extractStringField(payload, 'text'),
        extractStringField(payload, 'basis'),
      ]
        .filter(Boolean)
        .join(' ')
    case 'procedure_step':
      return [
        extractStringField(payload, 'text'),
        extractStringField(payload, 'note'),
      ]
        .filter(Boolean)
        .join(' ')
    case 'materials':
      return extractFromArrayField(payload, 'items', [
        'identifier',
        'title',
        'note',
      ])
    case 'metric':
      return extractStringField(payload, 'label')
    case 'gate':
      return extractStringField(payload, 'label')
    case 'structure':
      return ['title', 'caption', 'name', 'formula', 'smiles']
        .flatMap((field) => {
          const text = extractStringField(payload, field)

          return text ? [text] : []
        })
        .join(' ')
    case 'reaction':
      return [
        extractStringField(payload, 'title'),
        extractStringField(payload, 'caption'),
        extractStringField(payload, 'smiles'),
        extractFromArrayField(payload, 'rows', ['name', 'formula', 'note']),
      ]
        .filter(Boolean)
        .join(' ')
    case 'linked_record':
      return [
        extractStringField(payload, 'targetIdentifier'),
        extractStringField(payload, 'label'),
      ]
        .filter(Boolean)
        .join(' ')
    case 'protocol_reference':
      return [
        extractStringField(payload, 'protocolIdentifier'),
        extractStringField(payload, 'protocolTitle'),
      ]
        .filter(Boolean)
        .join(' ')
    case 'file':
      return [
        extractStringField(payload, 'displayName'),
        extractStringField(payload, 'fileIdentifier'),
      ]
        .filter(Boolean)
        .join(' ')
    default:
      return extractAllStrings(payload)
  }
}

function extractStringField(
  payload: NotebookBlock['payload'] | null,
  field: string,
): string {
  const value = z.string().safeParse(payload?.[field])

  return value.success ? value.data : ''
}

function extractFromArrayField(
  payload: NotebookBlock['payload'] | null,
  field: string,
  keys: string[],
): string {
  const arr = payload?.[field]

  if (!Array.isArray(arr)) return ''

  return arr
    .flatMap((item) => {
      if (!z.object({}).safeParse(item).success && !Array.isArray(item))
        return []
      // SAFETY: Only object/array membership is checked; payload field values remain raw, just as NotebookBlock's boundary contract specifies. Each requested key is decoded below, not the whole object.
      const obj = item as NotebookBlock['payload']

      const parts = keys.flatMap((k) => {
        const checked = z.string().safeParse(obj[k])

        if (!checked.success) return []
        const value = obj[k]

        return value ? [value] : []
      })

      const text = z
        .array(nativeTextInput)
        .parse(parts)
        .map((part) => String(part))
        .join(' ')

      return text ? [text] : []
    })
    .join(' ')
}

const nativeTextInput = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.custom<{ toString: () => string }>((value) => value instanceof Object),
])

const objectValueInput = z.custom<object>(
  (value) => value instanceof Object && !(value instanceof Function),
)

export function extractAllStrings<Value>(value: Value): string {
  if (value === null || value === undefined) return ''

  const text = z.string().safeParse(value)

  if (text.success) return text.data

  const list = z.array(z.unknown()).safeParse(value)

  if (list.success) {
    return list.data.map(extractAllStrings).filter(Boolean).join(' ')
  }

  const record = objectValueInput.safeParse(value)

  if (record.success) {
    return Object.values(record.data)
      .map(extractAllStrings)
      .filter(Boolean)
      .join(' · ')
  }

  return ''
}

// One row that cannot be read is left out; the rest are still worth showing.
function readableResult(row: SearchResultWire): RpcSearchResult[] {
  try {
    return [toSearchResult(row)]
  } catch (error) {
    console.error('Left out a search result that could not be read', error)

    return []
  }
}

export function executeSearch(
  client: DataClient,
  filters: SearchFilters,
): Promise<RpcSearchResult[]> {
  const args = buildSearchRpcArgs(filters)

  return client
    .rpc<SearchResultWire | SearchResultWire[]>(
      'search',
      toJsonObject(toJson(args)),
    )
    .then((raw) => {
      const rows = Array.isArray(raw) ? raw : [raw]

      return rows.flatMap(readableResult)
    })
}

export const searchQueryKeys = {
  search: (filters: SearchFilters) => {
    const parts: (string | number | boolean)[] = ['search-001', 'search']

    for (const [name, value] of Object.entries(filters).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      if (value !== undefined)
        parts.push(
          `${name}=${name === 'filter' ? JSON.stringify(value) : String(value)}`,
        )
    }

    return parts
  },
}

export type MatchTier = 0 | 1 | 2 | 3 | 4

export function matchTierForField(
  field: string,
  query: string,
  identifier: string,
): MatchTier {
  const q = query.trim().toLowerCase()

  if (q && field === 'identifier') {
    if (identifier.toLowerCase().includes(q)) return 0

    return 1
  }

  if (field === 'title') return 2

  if (field === 'tags' || field === 'status' || field === 'kind') return 3

  return 4
}

export function rankByTier(
  results: SearchResult[],
  query: string,
): SearchResult[] {
  const q = query.trim()

  if (!q) {
    return [...results].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    )
  }

  return [...results].sort((a, b) => {
    const tierA = matchTierForField(a.matchedField, q, a.identifier)
    const tierB = matchTierForField(b.matchedField, q, b.identifier)

    if (tierA !== tierB) return tierA - tierB

    if (b.rank !== a.rank) return b.rank - a.rank

    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  })
}

export interface SavedSearchFacets {
  type?: string[]
  project?: string[]
  updated?: '7d'
  owner?: string
  from?: string
  to?: string
  archived?: boolean

  filter?: FilterParam
  sort?: SearchSort

  text?: string
}

export interface SavedQuery {
  id: string
  name: string
  query: string

  facets?: SavedSearchFacets

  type?: string
  kind: string
  projectId: string
  status: string
  ownerId: string
  dateRange: string
  ts: number

  visibility?: 'private' | 'workspace'

  savedBy?: string

  lastUsed?: number
}

const SAVED_PREFIX = 'sheetbase-saved-searches'
const SAVED_MAX = 20

export function savedQueriesKey(workspaceId: string): string {
  return `${SAVED_PREFIX}-${workspaceId}`
}

export function loadSavedQueries(workspaceId: string): SavedQuery[] {
  try {
    const raw = localStorage.getItem(savedQueriesKey(workspaceId))

    if (!raw) return []
    const parsed = z.array(z.unknown()).safeParse(JSON.parse(raw))

    if (!parsed.success) return []

    return parsed.data
      .flatMap((entry) => {
        if (
          !z.object({ id: z.string(), name: z.string() }).safeParse(entry)
            .success
        )
          return []

        // SAFETY: Preserve the historical browser-entry contract: only id/name are checked here; remaining fields were written by saveQuery and older versions remain unnormalised.
        return [entry as SavedQuery]
      })
      .slice(0, SAVED_MAX)
  } catch {
    return []
  }
}

export function saveQuery(
  workspaceId: string,
  params: Omit<SavedQuery, 'id' | 'ts'>,
): SavedQuery[] {
  const existing = loadSavedQueries(workspaceId)

  const dedupKey = `${params.name}|${params.query}|${params.type ?? ''}|${params.kind}|${params.projectId}|${params.status}|${params.ownerId}|${params.dateRange}|${JSON.stringify(params.facets ?? null)}`

  const filtered = existing.filter((s) => {
    const key = `${s.name}|${s.query}|${s.type ?? ''}|${s.kind}|${s.projectId}|${s.status}|${s.ownerId}|${s.dateRange}|${JSON.stringify(s.facets ?? null)}`

    return key !== dedupKey
  })

  const entry: SavedQuery = {
    ...params,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
  }

  const next = [entry, ...filtered].slice(0, SAVED_MAX)

  try {
    localStorage.setItem(savedQueriesKey(workspaceId), JSON.stringify(next))
  } catch {
    /* ignore: private mode / disabled storage */
  }

  return next
}

export function deleteSavedQuery(
  workspaceId: string,
  id: string,
): SavedQuery[] {
  const existing = loadSavedQueries(workspaceId)
  const next = existing.filter((s) => s.id !== id)

  try {
    localStorage.setItem(savedQueriesKey(workspaceId), JSON.stringify(next))
  } catch {
    /* ignore */
  }

  return next
}

export type SuggestionKind = 'identifier' | 'tag' | 'type'

export interface SearchSuggestion {
  id: string
  kind: SuggestionKind
  label: string
  provenance: string

  applyQuery: string

  applyKind?: string
}

export function deriveSuggestions(
  results: SearchResult[],
  query: string,
): SearchSuggestion[] {
  const q = query.trim().toLowerCase()

  if (!q || results.length === 0) return []
  const suggestions: SearchSuggestion[] = []
  const seen = new Set<string>()

  for (const r of results) {
    if (
      r.matchedField === 'identifier' &&
      r.identifier.toLowerCase().includes(q)
    ) {
      const key = `id-${r.identifier}`

      if (!seen.has(key)) {
        seen.add(key)
        suggestions.push({
          id: key,
          kind: 'identifier',
          label: r.identifier,
          provenance: t('projects.search.identifierMatch', { title: r.title }),
          applyQuery: r.identifier,
        })
      }
    }
  }

  for (const r of results) {
    if (r.matchedField === 'tags') {
      const key = `tag-${r.identifier}`

      if (!seen.has(key)) {
        seen.add(key)
        suggestions.push({
          id: key,
          kind: 'tag',
          label: t('projects.search.recordsMatchingTag', {
            query: query.trim(),
          }),
          provenance: t('projects.search.tagMatch', {
            identifier: r.identifier,
          }),
          applyQuery: query.trim(),
        })
      }
    }
  }

  const kindCounts = new Map<string, number>()

  for (const r of results) {
    if (r.resultType === 'comment') continue
    kindCounts.set(r.kind, (kindCounts.get(r.kind) ?? 0) + 1)
  }

  if (kindCounts.size > 1) {
    for (const [kind, count] of kindCounts) {
      const key = `type-${kind}`

      if (!seen.has(key) && count > 0) {
        seen.add(key)
        suggestions.push({
          id: key,
          kind: 'type',
          label: t('projects.search.filterToKind', {
            kind: kindLabelForSuggestion(kind),
            count,
          }),
          provenance: t('projects.search.kindInCurrentResults', {
            count,
            kind: kindLabelForSuggestion(kind).toLowerCase(),
          }),
          applyQuery: query.trim(),
          applyKind: kind,
        })
      }
    }
  }

  return suggestions.slice(0, 6)
}

function kindLabelForSuggestion(kind: string): string {
  const labels = {
    experiment: t('projects.search.experiments'),
    sample: t('projects.search.samples'),
    material: t('projects.search.materials'),
    protocol_template: t('projects.search.protocols'),
    report: t('projects.search.reports'),
    file: t('projects.search.files'),
    notebook_template: t('projects.search.templates'),
  }

  return (
    Object.entries(labels).find(([key]) => key === kind)?.[1] ??
    recordKindName(kind)
  )
}

export interface SearchUrlParams {
  q: string
  type: string
  kind: string
  project: string
  status: string
  owner: string
  date: string
  sort: string
  selected: string
}

export const SEARCH_URL_DEFAULTS: SearchUrlParams = {
  q: '',
  type: '',
  kind: '',
  project: '',
  status: '',
  owner: '',
  date: 'all',
  sort: 'relevance',
  selected: '',
}

const searchUrlSchema = z.object({
  q: z.string().catch(''),
  type: z.enum(SEARCH_RESULT_TYPES).or(z.literal('')).catch(''),
  kind: z.string().catch(''),
  project: z.string().catch(''),
  status: z.string().catch(''),
  owner: z.string().catch(''),
  date: z.string().catch('all'),
  sort: z.enum(['relevance', 'updated']).catch('relevance'),
  selected: z.string().catch(''),
})

interface SearchUrlInput {
  q?: unknown
  type?: unknown
  kind?: unknown
  project?: unknown
  status?: unknown
  owner?: unknown
  date?: unknown
  sort?: unknown
  selected?: unknown
}

export function parseSearchUrl(search: SearchUrlInput): SearchUrlParams {
  return searchUrlSchema.parse(search)
}

export function serializeSearchUrl(
  params: Partial<SearchUrlParams>,
): SearchUrlParams {
  return { ...SEARCH_URL_DEFAULTS, ...params }
}

export interface DidYouMeanSuggestion {
  id: string
  kind: string
  identifier: string
  title: string
  similarity: number
}

export async function searchDidYouMean(
  client: DataClient,
  query: string,
  includeArchived = false,
): Promise<DidYouMeanSuggestion[]> {
  return client.rpc<DidYouMeanSuggestion[]>('search_did_you_mean', {
    p_query: query,
    p_limit: 5,
    p_include_archived: includeArchived,
  })
}

export interface CellMatch {
  dataset_id: string
  dataset_version_id: string
  dataset_name: string
  row_id: string
  field_label: string
  value_text: string
  snippet: string
  rank: number
}

export async function searchCells(
  client: DataClient,
  query: string,
  limit = 20,
): Promise<CellMatch[]> {
  return client.rpc<CellMatch[]>('search_cells', {
    p_query: query,
    p_limit: limit,
  })
}

export interface FileContentHit {
  file_id: string
  record_id: string
  identifier: string
  display_name: string
  line_number: number
  line_text: string
  snippet: string
  rank: number
}

export async function searchFileContents(
  client: DataClient,
  query: string,
  limit = 20,
): Promise<FileContentHit[]> {
  return client.rpc<FileContentHit[]>('search_file_contents', {
    p_query: query,
    p_limit: limit,
  })
}

export function savedQueryToSearch(saved: SavedQuery): {
  q: string
} & SavedSearchFacets {
  const facets = saved.facets ?? {}

  const text = z.string().safeParse(facets.text)

  const search: { q: string } & SavedSearchFacets = {
    q: text.success ? text.data : saved.query,
  }

  if (facets.filter) search.filter = facets.filter

  if (facets.sort) search.sort = facets.sort

  if (facets.type?.length) search.type = facets.type

  if (facets.project?.length) search.project = facets.project

  if (facets.updated === '7d') search.updated = '7d'

  if (facets.owner) search.owner = facets.owner

  if (facets.from) search.from = facets.from

  if (facets.to) search.to = facets.to

  if (facets.archived) search.archived = true

  return search
}

export function facetsOfSearch(
  search: { q: string } & SavedSearchFacets,
): SavedSearchFacets {
  const facets: SavedSearchFacets = {}

  if (search.type?.length) facets.type = search.type

  if (search.project?.length) facets.project = search.project

  if (search.updated === '7d') facets.updated = '7d'

  if (search.owner) facets.owner = search.owner

  if (search.from) facets.from = search.from

  if (search.to) facets.to = search.to

  if (search.archived) facets.archived = true

  if (search.filter) facets.filter = search.filter

  if (search.sort) facets.sort = search.sort
  facets.text = search.q.trim()

  return facets
}

export function saveCurrentSearch(
  workspaceId: string,
  name: string,
  search: { q: string } & SavedSearchFacets,
): SavedQuery[] {
  return saveQuery(workspaceId, {
    name: name.trim(),
    query: search.q,
    kind: '',
    projectId: '',
    status: '',
    ownerId: '',
    dateRange: 'all',
    facets: facetsOfSearch(search),
  })
}

interface SavedSearchWire {
  id: string
  name: string
  query: string
  facets: SavedSearchFacets | null
  created_at: string
  visibility?: 'private' | 'workspace'
  user_id?: string

  saved_search_uses?: { last_used_at: string }[]
}

function savedQueryFromWire(row: SavedSearchWire): SavedQuery {
  return {
    id: row.id,
    name: row.name,
    query: row.query,
    facets: row.facets ?? {},
    kind: '',
    projectId: '',
    status: '',
    ownerId: '',
    dateRange: 'all',
    ts: Date.parse(row.created_at),
    visibility: row.visibility ?? 'private',
    savedBy: row.user_id,
    lastUsed: row.saved_search_uses?.[0]
      ? Date.parse(row.saved_search_uses[0].last_used_at)
      : undefined,
  }
}

export const savedSearchQueryKey = (workspaceId: string) =>
  ['saved-searches', workspaceId] as const

export function fetchSavedSearches(client: DataClient): Promise<SavedQuery[]> {
  return client
    .list<SavedSearchWire>(
      'saved_searches',
      '?select=id,name,query,facets,created_at,visibility,user_id,saved_search_uses(last_used_at)&order=created_at.desc',
    )
    .then((rows) => rows.map(savedQueryFromWire))
}

export function saveSearchOnAccount(
  client: DataClient,
  name: string,
  search: { q: string } & SavedSearchFacets,
  visibility: 'private' | 'workspace' = 'private',
): Promise<SavedSearchWire | SavedSearchWire[]> {
  const {
    p_limit: _limit,
    p_offset: _offset,
    ...args
  } = buildSearchRpcArgs(
    urlFiltersToSearchFilters(
      { ...search, q: search.q.trim(), filter: decodeFilter(search.filter) },
      0,
    ),
  )

  return client.rpc<SavedSearchWire | SavedSearchWire[]>(
    'save_search',
    toJsonObject(
      toJson({
        p_name: name.trim(),
        p_query: search.q.trim(),
        p_facets: facetsOfSearch(search),
        p_visibility: visibility,

        p_arguments: args,
      }),
    ),
  )
}

export function touchSavedSearch(
  client: DataClient,
  id: string,
): Promise<void> {
  return client.rpc<void>('touch_saved_search', { p_id: id })
}

export function recentSavedSearches(
  saved: readonly SavedQuery[],
  count: number,
): SavedQuery[] {
  return [...saved]
    .sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0) || b.ts - a.ts)
    .slice(0, count)
}

export function setSavedSearchVisibility(
  client: DataClient,
  id: string,
  visibility: 'private' | 'workspace',
): Promise<SavedSearchWire | SavedSearchWire[]> {
  return client.rpc<SavedSearchWire | SavedSearchWire[]>(
    'update_saved_search',
    {
      p_id: id,
      p_visibility: visibility,
    },
  )
}

export function renameSavedSearch(
  client: DataClient,
  id: string,
  name: string,
): Promise<SavedSearchWire | SavedSearchWire[]> {
  return client.rpc<SavedSearchWire | SavedSearchWire[]>(
    'update_saved_search',
    { p_id: id, p_name: name.trim() },
  )
}

export function deleteSavedSearchOnAccount(
  client: DataClient,
  id: string,
): Promise<void> {
  return client.rpc<void>('delete_saved_search', { p_id: id })
}

export async function moveBrowserSavedSearches(
  client: DataClient,
  workspaceId: string,
): Promise<number> {
  const local = loadSavedQueries(workspaceId)

  if (!local.length) return 0

  for (const saved of [...local].reverse()) {
    await saveSearchOnAccount(client, saved.name, {
      q: saved.query,
      ...saved.facets,
    })
  }

  try {
    localStorage.removeItem(savedQueriesKey(workspaceId))
  } catch {
    /* ignore: private mode / disabled storage */
  }

  return local.length
}

interface SearchFacetWire {
  result_type: string
  kind: string
  project_id: string | null
  in_text: boolean
  match_count: number | string
}

export interface SearchFacetRow {
  group: SearchResultGroup
  projectId: string | null
  count: number
}

export function fetchSearchFacets(
  client: DataClient,
  filters: SearchFilters,
): Promise<SearchFacetRow[]> {
  const {
    p_limit: _limit,
    p_offset: _offset,
    p_sort: _sort,
    ...args
  } = buildSearchRpcArgs(filters)

  return client
    .rpc<SearchFacetWire[] | SearchFacetWire>(
      'search_facets',
      toJsonObject(toJson(args)),
    )
    .then((raw) =>
      (Array.isArray(raw) ? raw : [raw]).map((row) => ({
        group: searchResultGroup({
          resultType:
            SEARCH_RESULT_TYPES.find((type) => type === row.result_type) ??
            'record',
          kind: row.kind,
          matchedField: row.in_text ? 'block_text' : 'title',
        }),
        projectId: row.project_id,
        count: Number(row.match_count),
      })),
    )
}

export function summariseSearchFacets(
  rows: readonly SearchFacetRow[],
  chosen: { type?: readonly string[]; project?: readonly string[] },
) {
  const types = new Map<SearchResultGroup, number>()
  const projects = new Map<string, number>()
  const wantType = new Set(chosen.type)
  const wantProject = new Set(chosen.project)

  for (const row of rows) {
    const inProject =
      !wantProject.size ||
      (row.projectId !== null && wantProject.has(row.projectId))

    const inType = !wantType.size || wantType.has(row.group)

    if (inProject) types.set(row.group, (types.get(row.group) ?? 0) + row.count)

    if (inType && row.projectId)
      projects.set(
        row.projectId,
        (projects.get(row.projectId) ?? 0) + row.count,
      )
  }

  return { types, projects }
}
