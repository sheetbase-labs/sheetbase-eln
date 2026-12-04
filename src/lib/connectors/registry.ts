import type { ConnectorDirection, ConnectorType } from './types'
import { t } from '#/copy'
import type { AsmCapture } from '#/lib/instrument-data/asm'

export interface ConnectorTypeDescriptor {
  type: ConnectorType
  label: string
  description: string
  directions: ConnectorDirection[]
}

export const CONNECTOR_TYPE_CATALOGUE: ConnectorTypeDescriptor[] = [
  {
    type: 'instrument',
    label: t('data.connectorRegistry.scientificInstrument'),
    description: t('data.connectorRegistry.ingestOutputsFromLab'),
    directions: ['inbound'],
  },
  {
    type: 'storage',
    label: t('data.connectorRegistry.fileStorage'),
    description: t('data.connectorRegistry.watchFetchFilesFrom'),
    directions: ['inbound', 'outbound', 'bidirectional'],
  },
  {
    type: 'webhook',
    label: t('data.connectorRegistry.webhookEndpoint'),
    description: t('data.connectorRegistry.receiveEventsFromDeliver'),
    directions: ['inbound', 'outbound', 'bidirectional'],
  },
  {
    type: 'database',
    label: t('data.connectorRegistry.databaseDataPlatform'),
    description: t('data.connectorRegistry.queryPublishAgainstEnterprise'),
    directions: ['inbound', 'outbound', 'bidirectional'],
  },
  {
    type: 'custom',
    label: t('data.connectorRegistry.customIntegration'),
    description: t('data.connectorRegistry.workspaceBuiltIntegrationUsing'),
    directions: ['inbound', 'outbound', 'bidirectional'],
  },
]

export interface ParsedInstrumentPayload {
  metadata: Record<string, string>

  headers: string[]
  rows: Array<Record<string, string>>
  warnings: string[]

  asm?: AsmCapture
}

export interface IngestionParser {
  readonly parserId: string

  readonly version: number
  readonly label: string
  parse: (text: string) => ParsedInstrumentPayload
}

const parserRegistry = new Map<string, IngestionParser>()

export function registerParser(parser: IngestionParser): void {
  parserRegistry.set(parser.parserId, parser)
}

export function getParser(parserId: string): IngestionParser | undefined {
  return parserRegistry.get(parserId)
}

export function listParsers(): IngestionParser[] {
  return [...parserRegistry.values()]
}

export function formatParserIdentity(parser: IngestionParser): string {
  return `${parser.parserId}@${parser.version}`
}
