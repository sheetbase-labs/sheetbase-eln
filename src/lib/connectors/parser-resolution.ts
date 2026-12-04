import { z } from 'zod'
import type { DataClient } from '../data-client'
import { ImportParseError, parseImportText } from '../import-parse'
import { recogniseImportParser } from '../import/parsers'
import { layoutOf, readWithLayout } from '../import/parser-layout'
import type { ImportParserSignature } from '../import/parsers'
import type { ConnectorWire } from './types'
import { parserKindOf } from './builtin-parsers'
import type { ParserKind } from './builtin-parsers'
import { getParser } from './registry'
import type { ParsedInstrumentPayload } from './registry'

import './plate-reader'
import './instrument-parsers'

export type ParserVersionStatus = 'draft' | 'validated' | 'approved' | 'retired'

const columnSignatureSchema = z.object({
  requiredHeaders: z.array(z.string()),
  optionalHeaders: z.array(z.string()).optional(),
  requiresMetadata: z.boolean().optional(),
}) satisfies z.ZodType<ImportParserSignature>

export interface ResolvedParser {
  parserId: string
  parserVersionId: string
  key: string
  name: string
  format: string
  version: number
  status: ParserVersionStatus
  signature: ConnectorWire['config']
  kind: ParserKind
}

export class ParserResolutionError extends Error {
  readonly code: string
  readonly parserKey: string | null
  constructor(code: string, message: string, parserKey: string | null = null) {
    super(message)
    this.name = 'ParserResolutionError'
    this.code = code
    this.parserKey = parserKey
  }
}

interface ParserRow {
  id: string
  key: string
  name: string
  format: string
  parser_versions: Array<{
    id: string
    version: number
    status: ParserVersionStatus
    signature: ConnectorWire['config']
  }>
}

export function parserIdentity(parser: {
  key: string
  version: number
}): string {
  return `${parser.key}@${parser.version}`
}

export async function ensureBuiltinParsers(
  client: DataClient,
  workspaceId: string,
): Promise<void> {
  await client.rpc('ensure_builtin_parsers', { p_workspace_id: workspaceId })
}

export async function resolveParserVersion(
  client: DataClient,
  workspaceId: string,
  key: string,
): Promise<ResolvedParser> {
  const rows = await client.list<ParserRow>(
    'parsers',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}&key=eq.${encodeURIComponent(key)}&select=id,key,name,format,parser_versions(id,version,status,signature)&limit=1`,
  )

  const parser = rows.at(0)

  if (!parser) {
    throw new ParserResolutionError(
      'parser_unknown',
      `There is no parser called ${key}.`,
      key,
    )
  }

  const usable = parser.parser_versions.filter(
    (version) => version.status !== 'retired',
  )

  const approved = (
    usable.filter((version) => version.status === 'approved').length
      ? usable.filter((version) => version.status === 'approved')
      : usable
  )
    .sort((a, b) => b.version - a.version)
    .at(0)

  if (!approved) {
    throw new ParserResolutionError(
      'parser_not_approved',
      `${parser.name} has no usable version yet.`,
      key,
    )
  }

  return {
    parserId: parser.id,
    parserVersionId: approved.id,
    key: parser.key,
    name: parser.name,
    format: parser.format,
    version: approved.version,
    status: approved.status,
    signature: approved.signature,
    kind: parserKindOf(parser.key, approved.signature),
  }
}

export function builtinReader(parser: ResolvedParser) {
  const engine = z.string().safeParse(parser.signature['engine']).data ?? null

  const reader = getParser(engine ? engine.split('@')[0] : parser.key)

  if (!reader) return null

  if (engine && `${reader.parserId}@${reader.version}` !== engine) return null

  if (!engine && reader.version !== parser.version) return null

  return reader
}

export function readWithColumns(
  parser: ResolvedParser,
  text: string,
): ParsedInstrumentPayload {
  const layout = layoutOf(parser.signature)
  let preview
  let layoutRead: ParsedInstrumentPayload | null = null

  try {
    if (layout) {
      layoutRead = readWithLayout(text, layout)
      preview = {
        format: 'csv' as const,
        sheets: [
          {
            name: 'Sheet 1',
            headers: layoutRead.headers,
            rows: layoutRead.rows,
          },
        ],
        detectedTypes: [],
      }
    } else {
      preview = parseImportText(text, { header: true })
    }
  } catch (error) {
    if (error instanceof ImportParseError) {
      throw new ParserResolutionError('parse_failed', error.message, parser.key)
    }

    throw error
  }

  const sheet = preview.sheets[0]
  const decodedSignature = columnSignatureSchema.safeParse(parser.signature)

  if (!decodedSignature.success) {
    throw new ParserResolutionError(
      'parser_unsupported',
      `${parser.name} can’t read files from an instrument yet.`,
      parser.key,
    )
  }

  const signature = decodedSignature.data

  const recognised = recogniseImportParser(
    { format: preview.format, headers: sheet.headers, rawTextHint: text },
    [
      {
        key: parser.key,
        label: parser.name,
        format: preview.format,
        version: parser.version,
        status: 'approved',
        signature,
        plannedKeyHeaders: [],
        controlPattern: '',
      },
    ],
  )

  if (!recognised) {
    throw new ParserResolutionError(
      'parser_unrecognised',
      `The file doesn’t have the columns ${parser.name} needs (${signature.requiredHeaders.join(', ')}).`,
      parser.key,
    )
  }

  if (layoutRead) return layoutRead

  return {
    headers: sheet.headers,
    rows: sheet.rows,
    metadata: { format: preview.format },
    warnings: [],
  }
}
