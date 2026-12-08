import { z } from 'zod'

import { createHash } from 'node:crypto'

import { PAYLOAD_SCHEMA_VERSION, isRichTextPayload } from '../blocks'
import type { RichTextPayload } from '../blocks'
import { FILE_MAX_BYTES, isAllowedMediaType } from '../file-policy'
import { plainTextOf } from './eln-archive'
import { readZip, ZipReadError } from './zip-read'

export interface ImportedFile {
  /** Position in the experiment's file list; file blocks point at it. */
  key: number
  name: string
  mediaType: string
  bytes: Uint8Array
  sha256: string
}

export type ImportedBlock =
  | {
      type: 'rich_text'
      payload: unknown
      payload_schema_version: number
      order: number
    }
  | { type: 'file'; fileKey: number; order: number }

export interface ImportedExperiment {
  title: string
  tags: string[]

  blocks: ImportedBlock[]
  files: ImportedFile[]
  source: 'sheetbase' | 'ro-crate'
  sourceIdentifier: string | null
}

export interface ElnImportPlan {
  experiments: ImportedExperiment[]
  warnings: string[]
}

export class ElnImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ElnImportError'
  }
}

const MAX_TITLE = 300
const MAX_TAGS = 50

const archiveJson = z.json()

type ArchiveJson = z.infer<typeof archiveJson>

const archiveText = z.string()
const archiveJsonList = z.array(archiveJson)

function asList(value: ArchiveJson | undefined): readonly ArchiveJson[] {
  const list = archiveJsonList.safeParse(value).data

  if (list !== undefined) return list

  return value === undefined ? [] : [value]
}

function textOf(value: ArchiveJson | undefined): string | undefined {
  return archiveText.safeParse(value).data
}

interface CrateEntity {
  id: string

  typeValue: ArchiveJson
  types: readonly ArchiveJson[]
  name: string | undefined
  hasPart: readonly ArchiveJson[]

  text: string | undefined

  rawText: ArchiveJson
  description: string | undefined
  keywords: string | string[] | undefined
  identifier: string | undefined
}

const optionalCrateText = z.string().optional().catch(undefined)

const crateKeywords = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .catch(undefined)

const crateEntityFields = z.looseObject({
  '@id': z.string(),
  '@type': archiveJson.optional().catch(undefined),
  name: optionalCrateText,
  hasPart: archiveJson.optional().catch(undefined),
  text: archiveJson.optional().catch(undefined),
  description: optionalCrateText,
  keywords: crateKeywords,
  identifier: optionalCrateText,
})

function crateEntity(raw: ArchiveJson): CrateEntity | null {
  const decoded = crateEntityFields.safeParse(raw)

  if (!decoded.success) return null

  const fields = decoded.data

  return {
    id: fields['@id'],
    typeValue: fields['@type'] ?? null,
    types: asList(fields['@type']),
    name: fields.name,
    hasPart: asList(fields.hasPart),
    text: textOf(fields.text),
    rawText: fields.text ?? null,
    description: fields.description,
    keywords: fields.keywords,
    identifier: fields.identifier,
  }
}

const crateGraph = z.looseObject({ '@graph': z.array(archiveJson) })

const nativeExperiment = z.looseObject({
  record: archiveJson.optional().catch(undefined),
  blocks: archiveJsonList.optional().catch(undefined),
})

const nativeRecord = z.looseObject({
  title: optionalCrateText,
  tags: crateKeywords,
  identifier: optionalCrateText,
})

const looseNativeBlock = z.looseObject({
  type: z.string(),
  payload: archiveJson,
  order: archiveJson,
})

const crateReference = z.union([
  z.string(),
  z.looseObject({ '@id': z.string() }).transform((node) => node['@id']),
])

function refId(value: ArchiveJson | undefined): string | null {
  return crateReference.safeParse(value).data ?? null
}

function paragraphs(text: string): RichTextPayload {
  const content = text.split(/\r?\n/).map((line) =>
    line
      ? {
          type: 'paragraph' as const,
          content: [{ type: 'text' as const, text: line }],
        }
      : { type: 'paragraph' as const },
  )

  return {
    doc: {
      type: 'doc',
      content: content.length ? content : [{ type: 'paragraph' }],
    },
  }
}

function paragraphBlock(text: string, order: number): ImportedBlock {
  return {
    type: 'rich_text',
    payload: paragraphs(text),
    payload_schema_version: PAYLOAD_SCHEMA_VERSION,
    order,
  }
}

function decodeJson(bytes: Uint8Array, name: string): ArchiveJson {
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)

    return archiveJson.parse(JSON.parse(decoded))
  } catch {
    throw new ElnImportError(`${name} is not valid JSON.`)
  }
}

function clampTitle(title: string | undefined, fallback: string): string {
  const text = title?.trim() ?? ''

  return (text || fallback).slice(0, MAX_TITLE)
}

function splitKeywords(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value : (value ?? '').split(',')

  return [...new Set(raw.map((t) => t.trim()).filter(Boolean))].slice(
    0,
    MAX_TAGS,
  )
}

const MEDIA_TYPES_BY_EXTENSION = new Map<string, string>(
  Object.entries({
    csv: 'text/csv',
    tsv: 'text/plain',
    txt: 'text/plain',
    md: 'text/plain',
    json: 'application/json',
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    webp: 'image/webp',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    odt: 'application/vnd.oasis.opendocument.text',
    ods: 'application/vnd.oasis.opendocument.spreadsheet',
    odp: 'application/vnd.oasis.opendocument.presentation',
  }),
)

function mediaTypeFor(declared: string | undefined, name: string): string {
  const base = (declared ?? '').split(';')[0].trim().toLowerCase()

  if (base && base !== 'application/octet-stream') return base
  const extension = name.split('.').pop()?.toLowerCase() ?? ''

  return MEDIA_TYPES_BY_EXTENSION.get(extension) ?? 'application/octet-stream'
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function entryBytes(
  entries: Map<string, Uint8Array>,
  prefix: string,
  id: string,
): Uint8Array | undefined {
  const relative = id.replace(/^\.\//, '')
  const direct = entries.get(`${prefix}${relative}`)

  if (direct) return direct

  try {
    return entries.get(`${prefix}${decodeURIComponent(relative)}`)
  } catch {
    return undefined
  }
}

const crateChecksum = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/)
  .optional()
  .catch(undefined)

const crateFileFields = z.looseObject({
  encodingFormat: z.string().optional().catch(undefined),
  sha256: crateChecksum,
  identifier: z.string().optional().catch(undefined),
})

const nativeFilePayload = z.looseObject({
  fileIdentifier: z.string().optional(),
  fileRecordId: z.string().optional(),
})

export function parseElnArchive(bytes: Uint8Array): ElnImportPlan {
  let entries: Map<string, Uint8Array>

  try {
    entries = readZip(bytes)
  } catch (error) {
    if (error instanceof ZipReadError) throw new ElnImportError(error.message)
    throw error
  }

  const metadataPath = [...entries.keys()].find(
    (name) =>
      name === 'ro-crate-metadata.json' ||
      /^[^/]+\/ro-crate-metadata\.json$/.test(name),
  )

  if (!metadataPath) {
    throw new ElnImportError(
      'This is not a .eln archive: ro-crate-metadata.json is missing.',
    )
  }

  const prefix = metadataPath.slice(
    0,
    metadataPath.length - 'ro-crate-metadata.json'.length,
  )

  const metadataBytes = entries.get(metadataPath)

  if (!metadataBytes) {
    throw new ElnImportError(
      'This is not a .eln archive: ro-crate-metadata.json is missing.',
    )
  }

  const crate = crateGraph.safeParse(
    decodeJson(metadataBytes, 'ro-crate-metadata.json'),
  )

  if (!crate.success) {
    throw new ElnImportError('ro-crate-metadata.json has no @graph.')
  }

  const byId = new Map<string, CrateEntity>()
  const rawById = new Map<string, ArchiveJson>()

  for (const raw of crate.data['@graph']) {
    const entity = crateEntity(raw)

    if (entity) {
      byId.set(entity.id, entity)
      rawById.set(entity.id, raw)
    }
  }

  const rootEntity = byId.get('./')

  if (!rootEntity) throw new ElnImportError('The crate has no root dataset.')

  const warnings: string[] = []
  const experiments: ImportedExperiment[] = []

  for (const partRef of rootEntity.hasPart) {
    const id = refId(partRef)
    const entity = id ? byId.get(id) : undefined

    if (!id || !entity) continue

    if (!entity.types.includes('Dataset')) continue

    const nativePath = `${prefix}${id.replace(/^\.\//, '')}experiment.json`
    const nativeBytes = entries.get(nativePath)
    const label = clampTitle(entity.name, id)

    const fileParts = entity.hasPart
      .map(refId)
      .filter((p): p is string => !!p)
      .filter(
        (p) =>
          byId.get(p)?.typeValue === 'File' && !p.endsWith('/experiment.json'),
      )

    const isSidecar = (p: string) =>
      p.endsWith('/signatures.json') || p.endsWith('/audit.csv')

    if (fileParts.some(isSidecar)) {
      warnings.push(
        `${label}: signatures and audit history stay with the source; they were not imported.`,
      )
    }

    const files: ImportedFile[] = []
    const fileKeyByIdentifier = new Map<string, number>()
    const usedKeys = new Set<number>()

    for (const partId of fileParts.filter((p) => !isSidecar(p))) {
      const fields = crateFileFields.safeParse(rawById.get(partId)).data
      const part = byId.get(partId)
      const content = entryBytes(entries, prefix, partId)
      const name = clampTitle(part?.name, partId.split('/').pop() ?? partId)

      if (!content) {
        warnings.push(
          `${label}: "${name}" is listed but missing from the archive.`,
        )
        continue
      }

      if (
        fields?.sha256 &&
        fields.sha256.toLowerCase() !== sha256Hex(content)
      ) {
        warnings.push(
          `${label}: "${name}" did not match its checksum and was not imported.`,
        )
        continue
      }

      const mediaType = mediaTypeFor(fields?.encodingFormat, name)

      if (!isAllowedMediaType(mediaType)) {
        warnings.push(
          `${label}: "${name}" is a ${mediaType} file, which Sheetbase does not accept.`,
        )
        continue
      }

      if (content.length === 0 || content.length > FILE_MAX_BYTES) {
        warnings.push(
          `${label}: "${name}" is empty or over the file size limit.`,
        )
        continue
      }

      const key = files.length

      files.push({
        key,
        name,
        mediaType,
        bytes: content,
        sha256: sha256Hex(content),
      })

      if (fields?.identifier) fileKeyByIdentifier.set(fields.identifier, key)
    }

    // Files nothing in the notebook points at still arrive, as file blocks at the end.
    const trailingFileBlocks = (from: number): ImportedBlock[] =>
      files
        .filter((f) => !usedKeys.has(f.key))
        .flatMap((f, index) => [
          {
            type: 'file' as const,
            fileKey: f.key,
            order: from + index + 1,
          },
        ])

    if (nativeBytes) {
      const native = nativeExperiment.safeParse(
        decodeJson(nativeBytes, nativePath),
      )

      const data = native.success ? native.data : {}
      const record = nativeRecord.safeParse(data.record).data ?? null
      const blocks = data.blocks ?? []

      const sorted = blocks
        .flatMap((block) => {
          const parsed = looseNativeBlock.safeParse(block)

          return parsed.success ? [parsed.data] : []
        })
        .sort((a, b) => Number(a.order) - Number(b.order))

      const kept: ImportedBlock[] = []
      let dropped = blocks.length - sorted.length

      for (const block of sorted) {
        if (block.type === 'rich_text' && isRichTextPayload(block.payload)) {
          kept.push({
            type: 'rich_text',
            payload: block.payload,
            payload_schema_version: PAYLOAD_SCHEMA_VERSION,
            order: kept.length + 1,
          })
          continue
        }

        const pointer =
          block.type === 'file'
            ? nativeFilePayload.safeParse(block.payload).data
            : undefined

        const key = pointer?.fileIdentifier
          ? fileKeyByIdentifier.get(pointer.fileIdentifier)
          : undefined

        if (key !== undefined && !usedKeys.has(key)) {
          usedKeys.add(key)
          kept.push({ type: 'file', fileKey: key, order: kept.length + 1 })
          continue
        }

        dropped += 1
      }

      if (dropped > 0) {
        warnings.push(
          `${label}: ${dropped} block(s) that are not text or files were not imported.`,
        )
      }

      const text = kept.length ? kept : [paragraphBlock('', 1)]

      experiments.push({
        title: clampTitle(record?.title, label),
        tags: splitKeywords(record?.tags),
        blocks: [...text, ...trailingFileBlocks(text.length)],
        files,
        source: 'sheetbase',
        sourceIdentifier: record?.identifier ?? null,
      })
      continue
    }

    const text =
      entity.text ?? entity.description ?? plainTextOf(entity.rawText)

    experiments.push({
      title: label,
      tags: splitKeywords(entity.keywords),
      blocks: [paragraphBlock(text, 1), ...trailingFileBlocks(1)],
      files,
      source: 'ro-crate',
      sourceIdentifier: entity.identifier ?? null,
    })
  }

  if (experiments.length === 0) {
    throw new ElnImportError('The archive contains no experiments.')
  }

  return { experiments, warnings }
}
