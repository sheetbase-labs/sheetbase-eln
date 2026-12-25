import type { DataClient } from '#/lib/data-client'
import { objectPath, recordDestination, recordPath } from '#/lib/navigation'
import { resolveRecordByIdentifier } from '#/lib/record-resolver'
import { loadRecordKindNames } from '#/lib/record-kind-names'

export interface ResolvedObject {
  source: 'record' | 'registry'
  id: string
  identifier: string

  kind: string
  title: string

  matchedAlias?: string
}

interface Registry {
  kind: string
  table: string

  titleColumn: 'name' | 'title'
}

const REGISTRIES: readonly Registry[] = [
  { kind: 'project', table: 'projects', titleColumn: 'title' },
  { kind: 'dataset', table: 'datasets', titleColumn: 'name' },
  { kind: 'instrument', table: 'instruments', titleColumn: 'name' },
  { kind: 'sheet', table: 'sheet_instances', titleColumn: 'name' },
  { kind: 'pipeline', table: 'pipeline_definitions', titleColumn: 'name' },
  { kind: 'analysis', table: 'analysis_views', titleColumn: 'name' },
  { kind: 'analysis', table: 'analysis_definitions', titleColumn: 'name' },
  {
    kind: 'notebook_template',
    table: 'notebook_templates',
    titleColumn: 'name',
  },
]

interface NumberedRegistry {
  kind: string
  prefix: string
  table: string
  titleColumn: 'name' | 'scope_name' | 'counterparty'
}

/** Tables that store a plain number and show it with a prefix, as PLR-0001. */
const NUMBERED_REGISTRIES: readonly NumberedRegistry[] = [
  {
    kind: 'plate_run',
    prefix: 'PLR',
    table: 'plate_runs',
    titleColumn: 'name',
  },
  {
    kind: 'shipment',
    prefix: 'SHP',
    table: 'shipments',
    titleColumn: 'counterparty',
  },
  {
    kind: 'stocktake',
    prefix: 'ST',
    table: 'stocktakes',
    titleColumn: 'scope_name',
  },
]

interface NumberedRow {
  id: string
  name?: string | null
  scope_name?: string | null
  counterparty?: string | null
}

async function resolveNumbered(
  client: DataClient,
  identifier: string,
): Promise<ResolvedObject | null> {
  const code = /^([a-z]+)-?0*(\d{1,9})$/i.exec(identifier)

  const registry = NUMBERED_REGISTRIES.find(
    (known) => known.prefix === code?.[1]?.toUpperCase(),
  )

  if (!code || !registry) return null
  const number = code[2]

  const rows = await client.list<NumberedRow>(
    registry.table,
    `?number=eq.${number}&select=id,${registry.titleColumn}&limit=1`,
  )

  const row = rows.at(0)

  if (!row) return null
  const shown = `${registry.prefix}-${number.padStart(4, '0')}`

  return {
    source: 'registry',
    id: row.id,
    identifier: shown,
    kind: registry.kind,
    title: row[registry.titleColumn] ?? shown,
  }
}

interface RegistryRow {
  id: string
  display_id: string | null
  name?: string | null
  title?: string | null
}

export async function resolveRegistryObject(
  client: DataClient,
  identifier: string,
): Promise<ResolvedObject | null> {
  const numbered = await resolveNumbered(client, identifier)

  if (numbered) return numbered

  const exact = encodeURIComponent(identifier)

  const settled = await Promise.allSettled(
    REGISTRIES.map(async (registry) => {
      const rows = await client.list<RegistryRow>(
        registry.table,
        `?display_id=eq.${exact}&select=id,display_id,${registry.titleColumn}&limit=1`,
      )

      return { registry, row: rows.at(0) ?? null }
    }),
  )

  if (settled.every((result) => result.status === 'rejected')) {
    throw settled[0].reason
  }

  for (const result of settled) {
    if (result.status !== 'fulfilled' || !result.value.row) continue
    const { registry, row } = result.value
    const title = row[registry.titleColumn]

    return {
      source: 'registry',
      id: row.id,
      identifier: row.display_id ?? identifier,
      kind: registry.kind,
      title: title ? title : identifier,
    }
  }

  return null
}

async function resolveAlias(
  client: DataClient,
  identifier: string,
): Promise<ResolvedObject | null> {
  const aliases = await client.list<{ record_id: string; alias: string }>(
    'record_aliases',
    `?alias=ilike.${encodeURIComponent(identifier)}&select=record_id,alias&limit=1`,
  )

  const alias = aliases.at(0)

  if (!alias) return null

  const records = await client.list<{
    id: string
    identifier: string
    kind: string
    title: string
  }>(
    'records',
    `?id=eq.${encodeURIComponent(alias.record_id)}&deleted_at=is.null&select=id,identifier,kind,title&limit=1`,
  )

  const record = records.at(0)

  return record
    ? { source: 'record', ...record, matchedAlias: alias.alias }
    : null
}

export async function resolveObjectByIdentifier(
  client: DataClient,
  identifier: string,
): Promise<ResolvedObject | null> {
  const trimmed = identifier.trim()

  if (!trimmed) return null
  const record = await resolveRecordByIdentifier(client, trimmed)

  if (record) {
    await loadRecordKindNames(client)

    return { source: 'record', ...record }
  }

  const registry = await resolveRegistryObject(client, trimmed)

  if (registry) return registry

  return resolveAlias(client, trimmed)
}

export function resolvedObjectPath(object: ResolvedObject): string {
  return object.source === 'record'
    ? recordDestination(object.kind, object.id)
    : (objectPath(object.kind, object.id) ?? recordPath(object.id))
}
