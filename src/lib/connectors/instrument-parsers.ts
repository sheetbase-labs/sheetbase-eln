import type { z } from 'zod'
import { t } from '#/copy'
import { parseImportText } from '#/lib/import-parse'

import { PLATE_READER_PARSER_ID } from './plate-reader'
import { getParser, registerParser } from './registry'
import type { IngestionParser, ParsedInstrumentPayload } from './registry'

export const PLATE_GRID_PARSER_ID = 'sheetbase.plate-grid-csv'
export const QPCR_PARSER_ID = 'sheetbase.qpcr-results-csv'
export const HPLC_PARSER_ID = 'sheetbase.hplc-peaks-csv'
export const JSON_RECORDS_PARSER_ID = 'sheetbase.json-records'
export const DELIMITED_PARSER_ID = 'sheetbase.delimited'

const MAX_JSON_ROWS = 100_000

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function splitLines(text: string): string[] {
  return stripBom(text).split(/\r?\n/)
}

function guessDelimiter(line: string): string {
  const tabs = line.split('\t').length
  const commas = line.split(',').length
  const semis = line.split(';').length

  if (tabs > 1 && tabs >= commas && tabs >= semis) return '\t'

  return semis > commas ? ';' : ','
}

export function splitDelimited(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]

    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === delimiter && !inQuotes) {
      cells.push(current)
      current = ''
    } else {
      current += char
    }
  }

  cells.push(current)

  return cells.map((cell) => cell.trim())
}

function normaliseKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

const HASH_METADATA = /^#\s*([A-Za-z][A-Za-z0-9 _/.-]*?)\s*:\s*(.+)$/

const ROW_LABEL = /^[A-Za-z]{1,2}$/

function rowIndex(label: string): number {
  return label
    .toUpperCase()
    .split('')
    .reduce((acc, char) => acc * 26 + (char.charCodeAt(0) - 64), 0)
}

function isGridHeader(cells: string[]): boolean {
  if (ROW_LABEL.test(cells[0] ?? '')) return false
  const numeric = cells.slice(1).filter((cell) => /^\d{1,2}$/.test(cell))

  return (
    numeric.length >= 2 &&
    numeric.length === cells.slice(1).filter((c) => c !== '').length
  )
}

export function parsePlateGridCsv(text: string): ParsedInstrumentPayload {
  const warnings: string[] = []
  const metadata: Record<string, string> = {}
  const lines = splitLines(text)

  interface Block {
    title: string
    rows: Array<{ row: string; values: string[] }>
    columns: string[]
  }

  const blocks: Block[] = []
  let current: Block | null = null
  let pendingTitle = ''

  for (const raw of lines) {
    const line = raw.trim()

    if (line === '' || /^[,;\t\s]*$/.test(line)) {
      current = null
      continue
    }

    if (line.startsWith('#')) {
      const match = HASH_METADATA.exec(line)

      if (match) metadata[normaliseKey(match[1])] = match[2].trim()
      else
        warnings.push(
          t('data.instrumentParsers.unrecognisedMetadataLine', { line }),
        )
      continue
    }

    const cells = splitDelimited(line, guessDelimiter(line))

    if (isGridHeader(cells)) {
      current = {
        title: pendingTitle,
        rows: [],
        columns: cells.slice(1).filter((cell) => cell !== ''),
      }
      blocks.push(current)
      pendingTitle = ''
      continue
    }

    if (current && ROW_LABEL.test(cells[0])) {
      current.rows.push({ row: cells[0].toUpperCase(), values: cells.slice(1) })
      continue
    }

    const nonEmpty = cells.filter((cell) => cell !== '')

    if (nonEmpty.length === 1) {
      pendingTitle = nonEmpty[0]
    } else if (nonEmpty.length === 2 && !current) {
      metadata[normaliseKey(nonEmpty[0])] = nonEmpty[1]
    } else {
      warnings.push(`Ignored line outside the plate grid: ${line.slice(0, 80)}`)
    }
  }

  if (blocks.every((block) => block.rows.length === 0)) {
    throw new Error('No plate grid found in instrument output.')
  }

  const multiple = blocks.length > 1

  const headers = multiple
    ? ['Plate', 'Well', 'Row', 'Column', 'Value']
    : ['Well', 'Row', 'Column', 'Value']

  const rows: Array<Record<string, string>> = []
  blocks.forEach((block, blockIndex) => {
    const plate =
      block.title ||
      t('data.instrumentParsers.plate', { value: blockIndex + 1 })

    const sorted = [...block.rows].sort(
      (a, b) => rowIndex(a.row) - rowIndex(b.row),
    )

    for (const gridRow of sorted) {
      block.columns.forEach((column, index) => {
        const value = gridRow.values[index] ?? ''

        const record = {
          Well: `${gridRow.row}${Number(column)}`,
          Row: gridRow.row,
          Column: String(Number(column)),
          Value: value,
        }

        if (value !== '')
          rows.push(multiple ? { ...record, Plate: plate } : record)
      })
    }
  })

  metadata.plate_count = String(blocks.length)

  return { metadata, headers, rows, warnings }
}

const SECTION_LINE = /^\[(.+)\]$/
const STAR_METADATA = /^\*\s*([^=]+?)\s*=\s*(.*)$/
const CT_HEADER = /^(ct|cq|cp)(\s|$|\()|\bct\b|\bcq\b/i

function looksLikeQpcrHeader(cells: string[]): boolean {
  const lower = cells.map((cell) => cell.toLowerCase())

  return (
    lower.some((cell) => cell === 'well' || cell === 'well position') &&
    cells.some((cell) => CT_HEADER.test(cell))
  )
}

export function parseQpcrResultsCsv(text: string): ParsedInstrumentPayload {
  const warnings: string[] = []
  const metadata: Record<string, string> = {}
  const lines = splitLines(text)

  let inResults = false
  let sawSections = false
  let headers: string[] | null = null
  let delimiter = ','
  const rows: Array<Record<string, string>> = []
  let finished = false

  for (const raw of lines) {
    if (finished) break
    const line = raw.trim()
    const section = SECTION_LINE.exec(line)

    if (section) {
      sawSections = true

      if (inResults && headers) {
        finished = true
        continue
      }

      inResults = section[1].trim().toLowerCase() === 'results'
      continue
    }

    if (line === '') {
      if (headers && rows.length > 0) finished = true
      continue
    }

    if (headers === null) {
      const star = STAR_METADATA.exec(line)

      if (star) {
        metadata[normaliseKey(star[1])] = star[2].trim()
        continue
      }

      const hash = HASH_METADATA.exec(line)

      if (hash) {
        metadata[normaliseKey(hash[1])] = hash[2].trim()
        continue
      }

      if (sawSections && !inResults) {
        continue
      }

      const delim = guessDelimiter(line)
      const cells = splitDelimited(line, delim)

      if (looksLikeQpcrHeader(cells)) {
        headers = cells.filter((cell) => cell !== '')
        delimiter = delim
        continue
      }

      const kv = line.split(/\s*:\s*/)

      if (kv.length === 2 && kv[0] && kv[1] && !inResults) {
        metadata[normaliseKey(kv[0])] = kv[1]
      }

      continue
    }

    const cells = splitDelimited(line, delimiter)
    const row: Record<string, string> = {}
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? ''
    })

    if (Object.keys(row).some((header) => row[header] !== '')) rows.push(row)
  }

  if (!headers) {
    throw new Error(t('data.instrumentParsers.qpcrResultsTableWell'))
  }

  if (rows.length === 0) {
    throw new Error(t('data.instrumentParsers.dataRowsFoundInstrument'))
  }

  if (
    rows.some((row) =>
      Object.values(row).some((value) => /^undetermined$/i.test(value)),
    )
  ) {
    warnings.push(t('data.instrumentParsers.someWellsReportUndetermined'))
  }

  return { metadata, headers, rows, warnings }
}

function looksLikePeakHeader(cells: string[]): boolean {
  const hasRt = cells.some((cell) => /retention|^rt\b|^rt\s*\(/i.test(cell))
  const hasArea = cells.some((cell) => /area/i.test(cell))

  return hasRt && hasArea
}

export function parseHplcPeaksCsv(text: string): ParsedInstrumentPayload {
  const warnings: string[] = []
  const metadata: Record<string, string> = {}
  const lines = splitLines(text)

  let headers: string[] | null = null
  let delimiter = ','
  const rows: Array<Record<string, string>> = []

  for (const raw of lines) {
    const line = raw.trim()

    if (line === '') continue

    if (headers === null) {
      const hash = HASH_METADATA.exec(line)

      if (hash) {
        metadata[normaliseKey(hash[1])] = hash[2].trim()
        continue
      }

      const delim = guessDelimiter(line)
      const cells = splitDelimited(line, delim)

      if (looksLikePeakHeader(cells)) {
        headers = cells.filter((cell) => cell !== '')
        delimiter = delim
        continue
      }

      const nonEmpty = cells.filter((cell) => cell !== '')

      if (nonEmpty.length === 2) {
        metadata[normaliseKey(nonEmpty[0])] = nonEmpty[1]
      } else if (nonEmpty.length > 2) {
        metadata[normaliseKey(nonEmpty[0])] = nonEmpty.slice(1).join(' ')
      }

      continue
    }

    const cells = splitDelimited(line, delimiter)

    if (/^(total|sum|totals?)$/i.test(cells[0])) {
      warnings.push(
        t('data.instrumentParsers.summaryLineIgnored', {
          slice: line.slice(0, 80),
        }),
      )
      continue
    }

    const row: Record<string, string> = {}
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? ''
    })

    if (Object.keys(row).some((header) => row[header] !== '')) rows.push(row)
  }

  if (!headers) {
    throw new Error(t('data.instrumentParsers.peakTableRetentionTime'))
  }

  if (rows.length === 0) {
    throw new Error(t('data.instrumentParsers.dataRowsFoundInstrument'))
  }

  return { metadata, headers, rows, warnings }
}

function stringifyValue(value: z.core.util.JSONType): string {
  if (value === null) return ''

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- JSON.parse already establishes the recursive JSON contract; primitive variants have distinct instrument-cell formatting.
  switch (typeof value) {
    case 'string':
      return value
    case 'number':
    case 'boolean':
      return String(value)
    default:
      return JSON.stringify(value)
  }
}

export function parseJsonRecords(text: string): ParsedInstrumentPayload {
  let doc: z.core.util.JSONType

  try {
    // SAFETY: Built-in JSON.parse without a reviver can only construct recursive JSON values, never undefined, functions, symbols or native class instances.
    doc = JSON.parse(stripBom(text)) as z.core.util.JSONType
  } catch {
    throw new Error(t('data.instrumentParsers.instrumentOutputValidJson'))
  }

  const metadata: Record<string, string> = {}
  let records = doc

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Discriminate the parsed JSON union's object envelope from arrays and primitive documents.
  if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
    const key = ['rows', 'records', 'data', 'results'].find((name) =>
      Array.isArray(doc[name]),
    )

    if (!key) {
      throw new Error(t('data.instrumentParsers.jsonOutputMustArray'))
    }

    records = doc[key]
    const meta = doc.metadata

    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Optional metadata is an object variant of the already parsed JSON union; non-object metadata remains ignored.
    if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
      for (const [name, value] of Object.entries(meta)) {
        metadata[normaliseKey(name)] = stringifyValue(value)
      }
    }
  }

  if (!Array.isArray(records)) {
    throw new Error(t('data.instrumentParsers.jsonOutputMustArray2'))
  }

  if (records.length === 0) {
    throw new Error(t('data.instrumentParsers.dataRowsFoundInstrument'))
  }

  if (records.length > MAX_JSON_ROWS) {
    throw new Error(
      t('data.instrumentParsers.jsonOutputExceedsRows', { MAX_JSON_ROWS }),
    )
  }

  const headers: string[] = []
  const seen = new Set<string>()
  const rows: Array<Record<string, string>> = []

  for (const record of records) {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Parsed JSON row variants must be objects, not primitives or arrays, before reading cells.
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error(t('data.instrumentParsers.everyJsonRowMust'))
    }

    const row: Record<string, string> = {}

    for (const [name, value] of Object.entries(record)) {
      if (!seen.has(name)) {
        seen.add(name)
        headers.push(name)
      }

      row[name] = stringifyValue(value)
    }

    rows.push(row)
  }

  for (const row of rows) {
    for (const header of headers) row[header] ??= ''
  }

  return { metadata, headers, rows, warnings: [] }
}

const PARSERS: IngestionParser[] = [
  {
    parserId: PLATE_GRID_PARSER_ID,
    version: 1,
    label: t('data.instrumentParsers.plateReaderGridCsv'),
    parse: parsePlateGridCsv,
  },
  {
    parserId: QPCR_PARSER_ID,
    version: 1,
    label: t('data.instrumentParsers.qpcrResultsCsv'),
    parse: parseQpcrResultsCsv,
  },
  {
    parserId: HPLC_PARSER_ID,
    version: 1,
    label: t('data.instrumentParsers.hplcPeakTableCsv'),
    parse: parseHplcPeaksCsv,
  },
  {
    parserId: JSON_RECORDS_PARSER_ID,
    version: 1,
    label: t('data.instrumentParsers.jsonRecords'),
    parse: parseJsonRecords,
  },
]

for (const parser of PARSERS) registerParser(parser)

if (!getParser(DELIMITED_PARSER_ID)) {
  registerParser({
    parserId: DELIMITED_PARSER_ID,
    version: 1,
    label: t('data.instrumentParsers.delimitedTextCsvTsv'),
    parse: (text) => {
      const preview = parseImportText(text, { header: true })
      const sheet = preview.sheets[0]

      return {
        headers: sheet.headers,
        rows: sheet.rows,
        metadata: { format: preview.format },
        warnings: [],
      }
    },
  })
}

const SNIFF_LINES = 60

export function detectParserId(text: string): string {
  const body = stripBom(text)
  const trimmed = body.trimStart()

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON_RECORDS_PARSER_ID
  }

  const head = body.split(/\r?\n/).slice(0, SNIFF_LINES)

  const headCells = head.map((line) =>
    splitDelimited(line, guessDelimiter(line)),
  )

  if (head.some((line) => /^\[results\]$/i.test(line.trim()))) {
    return QPCR_PARSER_ID
  }

  if (headCells.some(isGridHeader)) return PLATE_GRID_PARSER_ID

  if (headCells.some(looksLikePeakHeader)) return HPLC_PARSER_ID

  if (head.some((line) => line.trim().startsWith('#'))) {
    return PLATE_READER_PARSER_ID
  }

  if (headCells.some(looksLikeQpcrHeader)) return QPCR_PARSER_ID

  return DELIMITED_PARSER_ID
}
