import { z } from 'zod'

import type { ExportCellValue } from './delimited'
import { ZipWriter } from './zip'

const version = z.union([z.string(), z.number()])

const evidenceSchema = z.looseObject({
  revision: z.looseObject({
    id: z.string(),
    workspaceId: z.string(),
    reason: z.string(),
    structureVersion: version,
    metadataVersion: version,
    integrityAlgorithm: z.string().nullable(),
    integrityDigest: z.string().nullable(),
    supersededByRevisionId: z.string().nullable(),
  }),
  record: z
    .looseObject({
      identifier: z.string().nullable(),
      title: z.string().nullable(),
      kind: z.string().nullable(),
      status: z.string().nullable(),
    })
    .nullable()
    .optional(),
  blockSnapshot: z.unknown(),
  sheetEvidence: z.array(
    z.looseObject({
      blockId: z.string(),
      instanceState: z.record(z.string(), z.unknown()).nullable().optional(),
      composedGrid: z.unknown().optional(),
    }),
  ),
  files: z.array(
    z.looseObject({
      fileObjectId: z.string(),
      fileRecordId: z.string(),
      storageKey: z.string(),
      storageBackend: z.string(),
      checksumAlgorithm: z.string(),
      checksum: z.string(),
      byteSize: version,
    }),
  ),
  signatures: z.array(z.unknown()),
})

const signatureSummary = z.object({
  signer_name: z.string().nullable().optional(),
  signed_at: z.string().nullable().optional(),
  signature_meaning: z.string().nullable().optional(),
})

export type EvidencePackageInput = z.infer<typeof evidenceSchema>

const evidenceInput = z.custom<EvidencePackageInput>(
  (input) => evidenceSchema.safeParse(input).success,
)

export function parseEvidencePackage<Input>(
  input: Input,
): EvidencePackageInput {
  return evidenceInput.parse(input)
}

function csvEscape(text: string | number | null): string {
  if (text === null) text = ''
  text = String(text)

  return `"${text.replaceAll('"', '""')}"`
}

const composedGridSchema = z.record(z.string(), z.unknown())

interface GridColumn {
  id: string
  label?: unknown
}

interface LocalField {
  fieldId: string
  label?: unknown
}

interface LocalValueRows {
  [rowKey: string]: Record<string, ExportCellValue>
}

const isString = (value: unknown): value is string =>
  z.string().safeParse(value).success

const isGridColumn = (value: unknown): value is GridColumn =>
  z.looseObject({ id: z.string() }).safeParse(value).success

const isLocalField = (value: unknown): value is LocalField =>
  z.looseObject({ fieldId: z.string() }).safeParse(value).success

const isRows = (value: unknown): value is LocalValueRows =>
  value instanceof Object

function cellText(cell: ExportCellValue): string {
  if (cell === null || cell === undefined) return ''

  return cell instanceof Object ? JSON.stringify(cell) : String(cell)
}

function gridForEvidence(
  evidence: EvidencePackageInput['sheetEvidence'][number],
) {
  const grid = composedGridSchema.safeParse(evidence.composedGrid).data

  const columns =
    grid && Object.hasOwn(grid, 'columns') ? grid.columns : undefined

  const rows = grid && Object.hasOwn(grid, 'rows') ? grid.rows : undefined

  if (
    Array.isArray(columns) &&
    columns.length > 0 &&
    columns.every(isGridColumn)
  ) {
    const headers = columns.map((c) =>
      isString(c.label) && c.label.trim() ? c.label : 'Column',
    )

    const cells = (Array.isArray(rows) ? rows : []).map((row) =>
      Array.isArray(row) ? row.map(cellText) : headers.map(() => ''),
    )

    return { headers, rows: cells }
  }

  const state = evidence.instanceState ?? {}

  const localFields = Array.isArray(state.localFields)
    ? state.localFields.filter(isLocalField)
    : []

  const headers = localFields.map((f) =>
    isString(f.label) ? f.label : String(f.fieldId),
  )

  const ids = localFields.map((f) => String(f.fieldId))

  const localValues = isRows(state.localValues) ? state.localValues : {}

  const cells = Object.values(localValues).map((row) =>
    ids.map((id) => cellText(row[id])),
  )

  return { headers, rows: cells }
}

export function addEvidenceEntries(
  writer: ZipWriter,
  input: EvidencePackageInput,
): void {
  writer.add('evidence.json', JSON.stringify(input, null, 2))

  writer.add('README.md', readme(input))

  for (const item of input.sheetEvidence) {
    const { headers, rows } = gridForEvidence(item)
    const lines = [headerLine(headers)]

    for (const row of rows) {
      lines.push(row.map(csvEscape).join(','))
    }

    writer.add(`grids/${item.blockId}.csv`, lines.join('\r\n') + '\r\n')
  }

  if (input.files.length > 0) {
    const manifest = [
      headerLine([
        'fileObjectId',
        'fileRecordId',
        'storageKey',
        'storageBackend',
        'checksumAlgorithm',
        'checksum',
        'byteSize',
      ]),
      ...input.files.map((f) =>
        [
          f.fileObjectId,
          f.fileRecordId,
          f.storageKey,
          f.storageBackend,
          f.checksumAlgorithm,
          f.checksum,
          f.byteSize,
        ]
          .map(csvEscape)
          .join(','),
      ),
    ].join('\r\n')

    writer.add('files/files-manifest.csv', manifest + '\r\n')
  }
}

export async function buildEvidencePackage(
  input: EvidencePackageInput,
): Promise<Uint8Array> {
  const writer = new ZipWriter()
  addEvidenceEntries(writer, input)

  const checksums = await checksumLines(writer)
  writer.add('checksums.sha256', checksums)

  return writer.stream()
}

function headerLine(headers: string[]): string {
  return headers.map(csvEscape).join(',')
}

export async function checksumLines(writer: ZipWriter): Promise<string> {
  const { createHash } = await import('node:crypto')
  const entries = writer.entries()
  const lines: string[] = []

  for (const [name, data] of entries) {
    const digest = createHash('sha256').update(data).digest('hex')
    lines.push(`${digest}  ${name}`)
  }

  return lines.join('\n') + '\n'
}

function signatureLines(signatures: readonly unknown[]): string[] {
  const rows = signatures.flatMap((entry) => {
    const parsed = signatureSummary.safeParse(entry)

    return parsed.success ? [parsed.data] : []
  })

  if (rows.length === 0) return ['- Signatures: none recorded on this revision']

  return rows.map(
    (row) =>
      `- Signed by ${row.signer_name ?? 'unnamed signer'} on ${row.signed_at ?? 'an unrecorded date'}${row.signature_meaning ? ` (${row.signature_meaning})` : ''}`,
  )
}

function readme(input: EvidencePackageInput): string {
  const lines: string[] = []
  lines.push('# Sheetbase submitted-evidence package', '')
  lines.push(
    'This package is an export of one submitted Notebook revision.',
    'The submitted revision is immutable evidence; live records, Sheets and',
    'Datasets may have changed since submission and do not affect this package.',
    '',
  )

  if (input.record) {
    lines.push(
      `- Record: ${input.record.identifier} — ${input.record.title}`,
      `- Kind: ${input.record.kind}`,
      `- Record status when exported: ${input.record.status}`,
    )
  }

  lines.push(...signatureLines(input.signatures))

  lines.push(
    `- Revision id: ${input.revision.id}`,
    `- Reason captured: ${input.revision.reason}`,
    `- Structure/metadata versions: ${input.revision.structureVersion}/${input.revision.metadataVersion}`,
    `- Integrity: ${input.revision.integrityAlgorithm ?? 'sha256'} ${input.revision.integrityDigest ?? '(no digest)'}`,
  )

  if (input.revision.supersededByRevisionId) {
    lines.push(
      `- Superseded by revision: ${input.revision.supersededByRevisionId}`,
    )
  }

  lines.push('', '## Contents', '')
  lines.push(
    '- `evidence.json` — complete machine-readable evidence document.',
    '- `grids/*.csv` — one CSV per submitted Sheet block (frozen render).',
    input.files.length > 0
      ? '- `files/files-manifest.csv` — attached files with sha256 checksums.'
      : '- No files were attached to this revision.',
    '- `checksums.sha256` — verify with `sha256sum -c checksums.sha256`.',
    '',
    'Review workflow state (submission, decisions, check results, signatures,',
    'comments) is included in evidence.json under the matching keys.',
    'Dataset bindings reference immutable Dataset Versions; their ids are in',
    '`evidence.json` under sheetEvidence[].datasetVersions.',
    '',
  )

  return lines.join('\n')
}
