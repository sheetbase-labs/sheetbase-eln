import { z } from 'zod'

import type { FieldMeaning } from '#/lib/field-meaning'
import type { RecordDataFormat } from '#/lib/record-address'
import { recordAddress } from '#/lib/record-address'

type Json = z.core.util.JSONType

export interface RecordDocumentRow {
  id: string
  identifier: string
  title: string
  kind: string
  status: string
  tags: string[]
  custom_fields: Record<string, Json> | null
  created_at: string | null
  updated_at: string | null
  archived_at: string | null
}

export interface RecordDocumentLink {
  link_type: string
  target_kind: string
  target_identifier: string
  target_record_id: string | null
}

export interface FieldEntry {
  key: string
  label: string
  value: Json
  description?: string
  unit?: { text: string; ucum: string | null }
  address?: string
  term?: {
    key: string
    label: string
    iri: string | null
    ontology: string | null
  }
}

export interface RecordDocument {
  address: string
  id: string
  identifier: string
  title: string
  kind: string
  status: string
  tags: string[]
  archived: boolean
  archivedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  fields: FieldEntry[]
  links: {
    type: string
    kind: string
    identifier: string
    address: string | null
  }[]
}

export interface RecordJsonLd extends RecordDocument {
  '@context': Record<string, string>
  '@id': string
  '@type': string
}

export interface DeletedRecordDocument {
  address: string
  id: string
  status: 'deleted'
  deletedAt: string | null
}

const UUID_VALUE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fieldEntry(
  publicUrl: string,
  meaning: FieldMeaning,
  value: Json,
): FieldEntry {
  const text = z.string().safeParse(value)

  const term = text.success
    ? meaning.terms.find((candidate) => candidate.key === text.data)
    : undefined

  const isReference =
    meaning.logicalType === 'reference' &&
    text.success &&
    UUID_VALUE.test(text.data)

  const entry: FieldEntry = {
    key: meaning.fieldKey,
    label: meaning.label,
    value,
  }

  if (meaning.description) entry.description = meaning.description

  if (meaning.unit) {
    entry.unit = { text: meaning.unit.text, ucum: meaning.unit.ucum }
  }

  if (isReference) entry.address = recordAddress(publicUrl, text.data)

  if (term) {
    entry.term = {
      key: term.key,
      label: term.label,
      iri: term.iri,
      ontology: term.ontology,
    }
  }

  return entry
}

/**
 * One record as data: its own address, its fields with units and terms, and
 * every link to another record as an address too. The JSON-LD form is the
 * same document with `@context`, `@id` and `@type`.
 */
export function buildRecordDocument(input: {
  publicUrl: string
  format: RecordDataFormat
  record: RecordDocumentRow
  links: RecordDocumentLink[]
  meanings: FieldMeaning[]
}): RecordDocument | RecordJsonLd {
  const { publicUrl, format, record, links, meanings } = input
  const address = recordAddress(publicUrl, record.id)
  const values = record.custom_fields ?? {}

  const fields = meanings
    .filter(
      (meaning) =>
        meaning.source === 'model' &&
        meaning.sourceId === record.kind &&
        Object.hasOwn(values, meaning.fieldKey),
    )
    .map((meaning) =>
      fieldEntry(publicUrl, meaning, values[meaning.fieldKey] ?? null),
    )

  const document: RecordDocument = {
    address,
    id: record.id,
    identifier: record.identifier,
    title: record.title,
    kind: record.kind,
    status: record.status,
    tags: record.tags,
    archived: record.archived_at !== null,
    archivedAt: record.archived_at,
    createdAt: record.created_at,
    updatedAt: record.updated_at,
    fields,
    links: links.map((link) => ({
      type: link.link_type,
      kind: link.target_kind,
      identifier: link.target_identifier,
      address: link.target_record_id
        ? recordAddress(publicUrl, link.target_record_id)
        : null,
    })),
  }

  if (format === 'json') return document

  return {
    '@context': {
      '@vocab': `${publicUrl.replace(/\/+$/, '')}/vocab#`,
      schema: 'https://schema.org/',
      dcterms: 'http://purl.org/dc/terms/',
      address: '@id',
      identifier: 'schema:identifier',
      title: 'schema:name',
      createdAt: 'dcterms:created',
      updatedAt: 'dcterms:modified',
    },
    '@id': address,
    '@type': 'Record',
    ...document,
  }
}

/** What anyone with access learns about a deleted record: nothing more. */
export function deletedRecordDocument(
  publicUrl: string,
  recordId: string,
  deletedAt: string | null,
): DeletedRecordDocument {
  return {
    address: recordAddress(publicUrl, recordId),
    id: recordId,
    status: 'deleted',
    deletedAt,
  }
}
