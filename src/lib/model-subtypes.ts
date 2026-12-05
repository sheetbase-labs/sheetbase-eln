import type { DataClient } from '#/lib/data-client'
import { z } from 'zod'
import {
  builtInModel,
  fetchAddedFieldValues,
  saveAddedFieldValues,
} from '#/lib/built-in-models'
import type { BuiltInModel, BuiltInModelHost } from '#/lib/built-in-models'
import { fetchModelFields } from '#/lib/model-fields'
import type {
  ModelFieldDefinition,
  ModelFieldRecordValues,
} from '#/lib/model-fields'
import { objectPath, recordDestination } from '#/lib/navigation'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'

export interface ModelType {
  id: string
  key: string
  name: string
  prefix: string
  parentKey: string | null
  lifecycle: string

  publishedVersionId: string | null

  versionIds: string[]
}

interface ModelRow {
  id: string
  key: string
  name: string
  identifier_prefix: string
  parent_key: string | null
  lifecycle: string
}

interface VersionRow {
  id: string
  model_id: string
  version: number
  lifecycle: string
}

export async function fetchModelTypes(
  client: DataClient,
): Promise<ModelType[]> {
  const [models, versions] = await Promise.all([
    client.list<ModelRow>(
      'record_models',
      '?select=id,key,name,identifier_prefix,parent_key,lifecycle&order=name.asc',
    ),
    client.list<VersionRow>(
      'record_model_versions',
      '?select=id,model_id,version,lifecycle&order=version.desc',
    ),
  ])

  return models.map((model) => {
    const own = versions.filter((version) => version.model_id === model.id)

    return {
      id: model.id,
      key: model.key,
      name: model.name,
      prefix: model.identifier_prefix,
      parentKey: model.parent_key,
      lifecycle: model.lifecycle,
      publishedVersionId:
        own.find((version) => version.lifecycle === 'published')?.id ?? null,
      versionIds: own.map((version) => version.id),
    }
  })
}

export function typeAncestors(
  types: readonly ModelType[],
  key: string,
): ModelType[] {
  const byKey = new Map(types.map((type) => [type.key, type]))
  const chain: ModelType[] = []
  const seen = new Set<string>([key])
  let parent = byKey.get(key)?.parentKey ?? null

  while (parent && !seen.has(parent)) {
    seen.add(parent)
    const type = byKey.get(parent)

    if (!type) break
    chain.push(type)
    parent = type.parentKey
  }

  return chain
}

export function typeRoot(types: readonly ModelType[], key: string): string {
  const byKey = new Map(types.map((type) => [type.key, type]))
  let current = key
  const seen = new Set<string>()

  for (;;) {
    const type = byKey.get(current)

    if (!type?.parentKey || seen.has(current)) return current
    seen.add(current)
    current = type.parentKey
  }
}

export interface TypeOption {
  type: ModelType

  depth: number
}

export function typeDescendants(
  types: readonly ModelType[],
  key: string,
): TypeOption[] {
  const out: TypeOption[] = []

  const walk = (parent: string, depth: number) => {
    if (depth > 64) return

    for (const type of types.filter((t) => t.parentKey === parent)) {
      out.push({ type, depth })
      walk(type.key, depth + 1)
    }
  }

  walk(key, 1)

  return out
}

export function pickableTypes(
  types: readonly ModelType[],
  rootKey: string,
): TypeOption[] {
  return typeDescendants(types, rootKey).filter(
    (option) => option.type.publishedVersionId !== null,
  )
}

export function typeForVersion(
  types: readonly ModelType[],
  versionId: string | null | undefined,
): ModelType | null {
  if (!versionId) return null

  return types.find((type) => type.versionIds.includes(versionId)) ?? null
}

export function typeHost(types: readonly ModelType[], key: string) {
  const root = typeRoot(types, key)
  const builtIn = builtInModel(root) ?? null

  return { root, builtIn, host: builtIn?.host ?? 'record' }
}

export interface FieldGroup {
  modelKey: string
  modelName: string
  fields: ModelFieldDefinition[]
}

export async function fetchTypeFields(
  client: DataClient,
  types: readonly ModelType[],
  rootKey: string,
  typeKey: string | null,
  pinnedVersionId?: string | null,
): Promise<FieldGroup[]> {
  const root = builtInModel(rootKey)
  const byKey = new Map(types.map((type) => [type.key, type]))
  const chain: ModelType[] = []

  if (typeKey && typeKey !== rootKey) {
    const own = byKey.get(typeKey)

    if (own) chain.push(...typeAncestors(types, typeKey).reverse(), own)
  } else if (!root) {
    const own = byKey.get(rootKey)

    if (own) chain.push(own)
  }

  const groups = await Promise.all([
    root
      ? fetchModelFields(client, root.key).then((fields): FieldGroup => ({
          modelKey: root.key,
          modelName: root.name,
          fields,
        }))
      : null,
    ...chain.map(async (type, index): Promise<FieldGroup | null> => {
      const versionId =
        index === chain.length - 1 && pinnedVersionId
          ? pinnedVersionId
          : type.publishedVersionId

      if (!versionId) return null
      const fields = await fetchModelFields(client, type.key, false, versionId)

      return { modelKey: type.key, modelName: type.name, fields }
    }),
  ])

  return groups.filter((group): group is FieldGroup => group !== null)
}

export type TypeHostTable = 'records' | 'project' | 'instrument'

export function hostTable(host: BuiltInModelHost): TypeHostTable {
  return host === 'record' ? 'records' : host
}

export async function setModelType(
  client: DataClient,
  host: BuiltInModelHost,
  objectId: string,
  typeKey: string | null,
  values: ModelFieldRecordValues['customFields'],
): Promise<{ identifier: string | null }> {
  const row = pipelineJsonObjectSchema.parse(
    await client.rpc('set_model_type', {
      p_host: hostTable(host),
      p_id: objectId,
      p_model_key: typeKey,
      p_custom_fields: pipelineJsonObjectSchema.parse(values),
    }),
  )

  const identifier = z.string().safeParse(row.identifier ?? row.display_id)

  return { identifier: identifier.success ? identifier.data : null }
}

export function fieldKeys(groups: readonly FieldGroup[]): Set<string> {
  return new Set(
    groups.flatMap((group) => group.fields.map((field) => field.fieldName)),
  )
}

export function valuesForType(
  current: ModelFieldRecordValues['customFields'],
  from: readonly FieldGroup[],
  to: readonly FieldGroup[],
) {
  const keep = fieldKeys(to)

  const labels = new Map(
    from.flatMap((group) =>
      group.fields.map((field) => [field.fieldName, field.label] as const),
    ),
  )

  const kept = Object.fromEntries(
    Object.entries(current).filter(([key]) => keep.has(key)),
  )

  const dropped: string[] = []

  for (const [key, value] of Object.entries(current)) {
    if (!keep.has(key) && value !== null && value !== '')
      dropped.push(labels.get(key) ?? key)
  }

  return { kept, dropped }
}

export async function saveNewObjectFields(
  client: DataClient,
  model: BuiltInModel,
  objectId: string,
  typeKey: string | null,
  values: ModelFieldRecordValues['customFields'],
): Promise<{ identifier: string | null }> {
  const parsedValues = pipelineJsonObjectSchema.parse(values)

  if (!typeKey) {
    await saveAddedFieldValues(client, model, objectId, parsedValues)

    return { identifier: null }
  }

  const { customFields } = await fetchAddedFieldValues(client, model, objectId)

  return setModelType(client, model.host, objectId, typeKey, {
    ...pipelineJsonObjectSchema.parse(customFields),
    ...parsedValues,
  })
}

export interface TypedObject {
  id: string
  identifier: string
  name: string

  href: string
  customFields: ModelFieldRecordValues['customFields']
}

export async function fetchTypedObjects(
  client: DataClient,
  types: readonly ModelType[],
  type: ModelType,
): Promise<TypedObject[]> {
  if (!type.versionIds.length) return []
  const { root, builtIn, host } = typeHost(types, type.key)
  const pins = `model_version_id=in.(${type.versionIds.join(',')})`

  if (host === 'project') {
    const rows = await client.list<{
      id: string
      display_id: string | null
      title: string
      custom_fields: ModelFieldRecordValues['customFields'] | null
    }>('projects', `?${pins}&select=id,display_id,title,custom_fields`)

    return rows.map((row) => ({
      id: row.id,
      identifier: row.display_id ?? '',
      name: row.title,
      href: objectPath('project', row.id) ?? '',
      customFields: pipelineJsonObjectSchema.parse(row.custom_fields ?? {}),
    }))
  }

  if (host === 'instrument') {
    const rows = await client.list<{
      id: string
      display_id: string | null
      name: string
      custom_fields: ModelFieldRecordValues['customFields'] | null
    }>('instruments', `?${pins}&select=id,display_id,name,custom_fields`)

    return rows.map((row) => ({
      id: row.id,
      identifier: row.display_id ?? '',
      name: row.name,
      href: objectPath('instrument', row.id) ?? '',
      customFields: pipelineJsonObjectSchema.parse(row.custom_fields ?? {}),
    }))
  }

  const rows = await client.list<{
    id: string
    identifier: string
    title: string
    kind: string
    custom_fields: ModelFieldRecordValues['customFields'] | null
  }>(
    'records',
    `?${pins}&deleted_at=is.null&order=updated_at.desc&select=id,identifier,title,kind,custom_fields`,
  )

  return rows.map((row) => ({
    id: row.id,
    identifier: row.identifier,
    name: row.title,
    href: builtIn
      ? recordDestination(row.kind, row.id)
      : `/models/${encodeURIComponent(root)}/records/${encodeURIComponent(row.id)}`,
    customFields: pipelineJsonObjectSchema.parse(row.custom_fields ?? {}),
  }))
}
