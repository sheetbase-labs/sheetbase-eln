import { z } from 'zod'

import type { DataClient } from './data-client'
import type { NotebookBlock, NotebookRecord, RecordWire } from './notebook-data'
import { toRecord } from './notebook-data'
import { now as appNow } from '#/lib/clock'

export type TemplateKind = 'protocol_template'

export const TEMPLATE_KINDS: readonly TemplateKind[] = [
  'protocol_template',
] as const

export function isTemplateKind(kind: string): kind is TemplateKind {
  return kind === 'protocol_template'
}

export const TEMPLATE_KIND_PREFIX: Record<TemplateKind, string> = {
  protocol_template: 'PRT',
}

export const TEMPLATE_KIND_LABEL: Record<TemplateKind, string> = {
  protocol_template: 'Protocol',
}

export type ProtocolTemplateStatus = 'draft' | 'under_review' | 'active'

export type NotebookTemplateStatus = 'draft' | 'validated'

export type TemplateStatus = ProtocolTemplateStatus | NotebookTemplateStatus

export const INSTANTIABLE_STATUSES: Record<TemplateKind, readonly string[]> = {
  protocol_template: ['active'],
}

export function isInstantiable(
  kind: TemplateKind,
  status: string,
  archivedAt: string | null,
): boolean {
  if (archivedAt !== null) return false

  return INSTANTIABLE_STATUSES[kind].includes(status)
}

export const TEMPLATE_TRANSITIONS: Record<
  TemplateKind,
  Record<string, readonly string[]>
> = {
  protocol_template: {
    draft: ['active', 'under_review'],
    under_review: ['active', 'draft'],
    active: ['draft'],
  },
}

export function allowedTemplateTransitions(
  kind: TemplateKind,
  from: string,
): readonly string[] {
  const fromMap = TEMPLATE_TRANSITIONS[kind]

  return from in fromMap ? fromMap[from] : []
}

export function isAllowedTemplateTransition(
  kind: TemplateKind,
  from: string,
  to: string,
): boolean {
  return allowedTemplateTransitions(kind, from).includes(to)
}

export type TargetKind = 'experiment' | 'protocol_template'

export const INSTANTIABLE_TARGET_KINDS: Record<
  TemplateKind,
  readonly TargetKind[]
> = {
  protocol_template: ['experiment', 'protocol_template'],
}

export interface TemplateRecord extends NotebookRecord {
  kind: TemplateKind
}

export interface TemplateLinkWire {
  id: string
  source_record_id: string
  target_record_id: string | null
  target_kind: string
  target_identifier: string
  link_type: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- PostgREST returns this JSONB column as stored; the link types name their own keys and `toTemplateLink` passes them through.
  link_metadata: Record<string, unknown> | null
  created_at: string
}

export interface TemplateLink {
  id: string
  sourceRecordId: string
  targetRecordId: string | null
  targetKind: string
  targetIdentifier: string
  linkType: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The same JSONB column, carried through unchanged; the link type owns the keys.
  linkMetadata: Record<string, unknown>
  createdAt: string
}

export function toTemplateLink(row: TemplateLinkWire): TemplateLink {
  return {
    id: row.id,
    sourceRecordId: row.source_record_id,
    targetRecordId: row.target_record_id,
    targetKind: row.target_kind,
    targetIdentifier: row.target_identifier,
    linkType: row.link_type,
    linkMetadata: row.link_metadata ?? {},
    createdAt: row.created_at,
  }
}

export function fetchTemplates(
  client: DataClient,
  opts: {
    kind?: TemplateKind
    status?: string
    includeArchived?: boolean
    search?: string
  } = {},
): Promise<NotebookRecord[]> {
  const parts: string[] = [
    'kind=eq.protocol_template',
    'deleted_at=is.null',
    'order=archived_at.asc,identifier.asc',
  ]

  if (opts.kind) {
    parts[0] = `kind=eq.${opts.kind}`
  }

  if (opts.status) {
    parts.push(`status=eq.${opts.status}`)
  }

  if (!opts.includeArchived) {
    parts.push('archived_at=is.null')
  }

  if (opts.search && opts.search.trim()) {
    const q = encodeURIComponent(opts.search.trim().replace(/[,*]/g, ''))
    parts.push(`(identifier=ilike.${q}*,title=ilike.${q}*)`)
  }

  return client
    .list<RecordWire>(
      'records',
      `?${parts.join('&')}&select=id,workspace_id,project_id,folder_id,kind,identifier,title,status,tags,structure_version,metadata_version,created_at,updated_at,archived_at,deleted_at,created_by_user_id,updated_by_user_id,locked_at,locked_by_revision_id`,
    )
    .then((rows) => rows.map(toRecord))
}

export function fetchTemplateLinks(
  client: DataClient,
  recordId: string,
): Promise<TemplateLink[]> {
  return client
    .list<TemplateLinkWire>(
      'record_links',
      `?source_record_id=eq.${recordId}&link_type=eq.template&order=created_at.asc`,
    )
    .then((rows) => rows.map(toTemplateLink))
}

export function instantiateTemplate(
  client: DataClient,
  params: {
    templateRecordId: string
    targetProjectId: string
    targetKind: TargetKind
    title?: string
  },
): Promise<{
  record: NotebookRecord
  blocks: unknown[]
  revision: { id: string; reason: string }
  link: TemplateLink
}> {
  return client.rpc('instantiate_template', {
    p_template_record_id: params.templateRecordId,
    p_target_project_id: params.targetProjectId,
    p_target_kind: params.targetKind,
    p_title: params.title ?? null,
  })
}

export const templateQueryKeys = {
  list: (filters?: {
    kind?: string
    status?: string
    search?: string
    includeArchived?: boolean
  }) => ['sci-006', 'templates', filters ?? {}] as const,

  links: (recordId: string) => ['sci-006', 'template-links', recordId] as const,

  usage: (recordId: string) => ['tpl-001', 'template-usage', recordId] as const,
}

export function archiveTemplate(
  client: DataClient,
  recordId: string,
  expectedMetadataVersion: number,
): Promise<NotebookRecord> {
  return client.rpc('archive_record', {
    p_record_id: recordId,
    p_expected_metadata_version: expectedMetadataVersion,
  })
}

export interface DuplicateTemplateResult {
  record: NotebookRecord
  blocks: NotebookBlock[]
}

export function duplicateTemplate(
  client: DataClient,
  params: {
    template: NotebookRecord
    blocks: NotebookBlock[]
    targetProjectId: string
    title: string
  },
): Promise<DuplicateTemplateResult> {
  if (params.template.kind === 'notebook_template') {
    throw new Error(
      'Legacy notebook template records cannot be duplicated. Use createNotebookTemplate.',
    )
  }

  const blocks = params.blocks
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((block) => ({
      type: block.type,
      payload: block.payload,
      payload_schema_version: block.payloadSchemaVersion,
      order: block.order,
    }))

  return client.rpc('create_record_with_blocks', {
    p_project_id: params.targetProjectId,
    p_kind: params.template.kind,
    p_title: params.title,
    p_status: 'draft',
    p_tags: params.template.tags,
    p_blocks: blocks,
    p_properties: params.template.properties,
  })
}

export interface TemplateExport {
  schema: 'sheetbase-template-export'
  schemaVersion: 1
  exportedAt: string
  template: {
    identifier: string
    kind: string
    title: string
    status: string
    tags: string[]
    structureVersion: number
    metadataVersion: number
    // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- An export document: the record stores this JSONB as it stands, and an importer decodes the keys it knows.
    properties: Record<string, unknown>
  }
  blocks: Array<{
    type: string
    // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- An export document: a block's JSONB payload belongs to its block type, so this file cannot name its keys.
    payload: Record<string, unknown>
    payloadSchemaVersion: number
    order: number
  }>
}

export function buildTemplateExport(
  template: NotebookRecord,
  blocks: NotebookBlock[],
  now: number = appNow().getTime(),
): TemplateExport {
  return {
    schema: 'sheetbase-template-export',
    schemaVersion: 1,
    exportedAt: new Date(now).toISOString(),
    template: {
      identifier: template.identifier,
      kind: template.kind,
      title: template.title,
      status: template.status,
      tags: template.tags,
      structureVersion: template.structureVersion,
      metadataVersion: template.metadataVersion,
      properties: template.properties,
    },
    blocks: blocks
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((block) => ({
        type: block.type,
        payload: block.payload,
        payloadSchemaVersion: block.payloadSchemaVersion,
        order: block.order,
      })),
  }
}

export interface TemplateUsageLinkWire {
  id: string
  source_record_id: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- PostgREST returns this JSONB column as stored; `toTemplateUsageItem` reads the one key it needs.
  link_metadata: Record<string, unknown> | null
  created_at: string
}

export interface TemplateUsageItem {
  id: string
  recordId: string
  templateRevisionId: string | null
  createdAt: string
}

export function toTemplateUsageItem(
  row: TemplateUsageLinkWire,
): TemplateUsageItem {
  const meta = row.link_metadata ?? {}
  const revisionId = z.string().safeParse(meta.template_revision_id).data

  return {
    id: row.id,
    recordId: row.source_record_id,
    templateRevisionId: revisionId ?? null,
    createdAt: row.created_at,
  }
}

export function fetchTemplateUsage(
  client: DataClient,
  templateId: string,
  limit = 25,
): Promise<TemplateUsageItem[]> {
  return client
    .list<TemplateUsageLinkWire>(
      'record_links',
      `?target_record_id=eq.${templateId}&link_type=eq.template&order=created_at.desc&limit=${limit}&select=id,source_record_id,link_metadata,created_at`,
    )
    .then((rows) => rows.map(toTemplateUsageItem))
}

const MANAGING_ROLES = new Set(['owner', 'admin'])

export function canManageTemplate(
  template: NotebookRecord,
  currentUserId: string | null,
  role: string | null,
): boolean {
  if (!currentUserId) return false

  if (template.createdByUserId === currentUserId) return true

  return Boolean(role && MANAGING_ROLES.has(role))
}

export function archiveDependencyWarning(usageCount: number): string | null {
  if (usageCount <= 0) return null

  return `This template has been used ${usageCount} ${
    usageCount === 1 ? 'time' : 'times'
  }. Existing records keep their own copy and are unaffected, but the template will no longer be available for new instantiations.`
}

export interface TemplateFavouritesStore {
  list: () => string[]
  has: (id: string) => boolean
  toggle: (id: string) => boolean
  set: (ids: string[]) => void
}

export function templateFavouritesStorageKey(
  workspaceId: string,
  userId: string,
): string {
  return ['sheetbase-template-favourites-v1', workspaceId, userId]
    .map(encodeURIComponent)
    .join(':')
}

export function createTemplateFavouritesStore({
  workspaceId,
  userId,
  storage,
}: {
  workspaceId: string
  userId: string
  storage?: Storage
}): TemplateFavouritesStore {
  const key = templateFavouritesStorageKey(workspaceId, userId)
  let resolvedStorage: Storage | null = storage ?? null

  if (!resolvedStorage && typeof window !== 'undefined') {
    try {
      resolvedStorage = window.localStorage
    } catch {
      resolvedStorage = null
    }
  }

  function read(): string[] {
    if (!resolvedStorage) return []

    try {
      const parsed: unknown = JSON.parse(resolvedStorage.getItem(key) ?? '[]')

      if (!Array.isArray(parsed)) return []
      const ids: string[] = []

      for (const id of parsed) {
        const text = z.string().safeParse(id).data

        if (text !== undefined) ids.push(text)
      }

      return ids
    } catch {
      return []
    }
  }

  function write(ids: string[]) {
    try {
      resolvedStorage?.setItem(key, JSON.stringify(ids))
    } catch {
      // Storage may be unavailable (private browsing / quota). Favourites
      // still work in-memory for the session; they just cannot persist.
    }
  }

  return {
    list: read,
    has(id) {
      return read().includes(id)
    },
    toggle(id) {
      const ids = read()

      const next = ids.includes(id)
        ? ids.filter((existing) => existing !== id)
        : [...ids, id]

      write(next)

      return next.includes(id)
    },
    set(ids) {
      write(ids)
    },
  }
}
