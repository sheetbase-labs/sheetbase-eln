import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import type { PluginValueBag } from '#/lib/extensions/plugin-values'

/** What a plugin is told about a record: plain data, never more than the page already holds. */
export function pluginRecordBag(record: NotebookRecord): PluginValueBag {
  return {
    id: record.id,
    kind: record.kind,
    identifier: record.identifier,
    title: record.title,
    status: record.status,
    project_id: record.projectId,
    tags: record.tags,
    properties: record.properties,
    custom_fields: record.customFields ?? {},
    locked: record.lockedAt !== null,
    archived: record.archivedAt !== null,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  }
}

/** A page without the full record can still say which one it is. */
export function pluginRecordIdentity(record: {
  id: string
  kind: string
  identifier: string
  title: string
  status?: string
}): PluginValueBag {
  return { ...record, status: record.status ?? '' }
}

export function pluginBlockBag(block: NotebookBlock): PluginValueBag {
  return {
    id: block.id,
    type: block.type,
    order: block.order,
    payload: block.payload,
  }
}
