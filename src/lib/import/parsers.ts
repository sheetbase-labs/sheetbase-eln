import type { ImportFormat, ImportPreview } from '#/lib/import-parse'

export interface ImportParserSignature {
  requiredHeaders: string[]

  optionalHeaders?: string[]

  requiresMetadata?: boolean
}

export interface ImportParserDefinition {
  key: string
  label: string
  format: ImportFormat
  version: number

  status: 'approved' | 'draft'
  signature: ImportParserSignature

  plannedKeyHeaders: string[]

  controlHeader?: string
  controlPattern: string
}

export const IMPORT_PARSERS: ImportParserDefinition[] = [
  {
    key: 'sheetbase.plate-map',
    label: 'PR-01 plate map',
    format: 'xlsx',
    version: 1,
    status: 'approved',
    signature: {
      requiredHeaders: ['sample', 'well'],
      optionalHeaders: ['dilution', 'od', 'od450', 'conc', 'raw', 'read time'],
    },
    plannedKeyHeaders: ['sample'],
    controlHeader: 'sample',
    controlPattern: '^(blank|ctrl|control|nc|pc|neg|pos)$',
  },
  {
    key: 'sheetbase.plate-reader-csv',
    label: 'Plate reader CSV',
    format: 'csv',
    version: 1,
    status: 'approved',
    signature: {
      requiredHeaders: ['sample', 'well'],
      optionalHeaders: ['od', 'od450', 'raw', 'conc', 'dilution'],
      requiresMetadata: true,
    },
    plannedKeyHeaders: ['sample'],
    controlHeader: 'sample',
    controlPattern: '^(blank|ctrl|control|nc|pc|neg|pos)$',
  },
  {
    key: 'sheetbase.tb02-turbidity',
    label: 'TB-02 CSV firmware 4',
    format: 'csv',
    version: 4,
    status: 'draft',
    signature: {
      requiredHeaders: ['sample', 'ntu', 'dil', 'timestamp'],
    },
    plannedKeyHeaders: ['sample'],
    controlHeader: 'sample',
    controlPattern: '^(blank|ctrl|control|nc|pc|neg|pos)$',
  },
]

export interface ParserRecognition {
  key: string
  label: string
  format: ImportFormat
  version: number
  confidence: number
  matchedHeaders: string[]
}

function headerTokens(headers: string[]): Set<string> {
  const set = new Set<string>()

  for (const header of headers) {
    const normalised = header.trim().toLowerCase()
    set.add(normalised)

    const first = normalised.split(/[\s(/[]/)[0]

    if (first) set.add(first)
  }

  return set
}

export function recogniseImportParser(
  input: {
    format: ImportFormat
    headers: string[]
    rawTextHint?: string | null
  },
  parsers: ImportParserDefinition[] = IMPORT_PARSERS,
): ParserRecognition | null {
  const present = headerTokens(input.headers)

  const hasMetadata = /^#\s*[A-Za-z][\w /.-]*\s*:/m.test(
    input.rawTextHint ?? '',
  )

  let best: ParserRecognition | null = null

  for (const parser of parsers) {
    if (parser.format !== input.format) continue

    if (parser.status !== 'approved') continue

    if (parser.signature.requiresMetadata && !hasMetadata) continue

    const required = parser.signature.requiredHeaders.map((header) =>
      header.trim().toLowerCase(),
    )

    if (!required.every((header) => present.has(header))) continue

    const optional = (parser.signature.optionalHeaders ?? []).map((header) =>
      header.trim().toLowerCase(),
    )

    const matchedOptional = optional.filter((header) => present.has(header))

    const confidence =
      (required.length + matchedOptional.length) /
      Math.max(required.length + optional.length, 1)

    if (!best || confidence > best.confidence) {
      best = {
        key: parser.key,
        label: parser.label,
        format: parser.format,
        version: parser.version,
        confidence: Math.round(confidence * 100) / 100,
        matchedHeaders: [...required, ...matchedOptional],
      }
    }
  }

  return best
}

export function previewHeaderSample(preview: ImportPreview) {
  const sheet = preview.sheets.at(0)

  return {
    headers: sheet?.headers ?? [],
    rowCount: preview.sheets.reduce(
      (total, item) => total + item.rows.length,
      0,
    ),
    sheetNames: preview.sheets.map((item) => item.name),
  }
}
