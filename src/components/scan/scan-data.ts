import type { Tone } from '#/components/ui/status'
import { intakeHealth } from '#/components/instruments/instruments-data'
import { sampleStatus } from '#/components/samples/samples-data'
import type { DataClient } from '#/lib/data-client'
import { loadRecordKindNames, recordKindName } from '#/lib/record-kind-names'
import { resolveRegistryObject } from '#/lib/object-resolver'
import type { ResolvedObject } from '#/lib/object-resolver'
import { notebookDataClient } from '#/lib/notebook-data'
import { listByIds } from '#/lib/chunk-ids'

export interface ScanTarget {
  id: string

  identifier: string
  title: string
  kind: 'sample' | 'experiment' | 'record' | 'instrument' | 'object'

  recordKind?: string

  objectKind?: string
  status: { tone: Tone; label: string }

  line: string

  matchedAlias?: string
}

export interface RecordWire {
  id: string
  identifier: string
  title: string
  kind: string
  status: string
}

export interface InstrumentWire {
  id: string
  display_id: string | null
  name: string
  instrument_type: string
  intake_method: string
}

interface AliasWire {
  record_id: string
  alias: string
}

const RECORD_FIELDS = 'id,identifier,title,kind,status'
const INSTRUMENT_FIELDS = 'id,display_id,name,instrument_type,intake_method'

interface KindLabels {
  [kind: string]: string
}

const KIND_LABELS: KindLabels = {
  sample: 'Sample',
  experiment: 'Experiment',
  material: 'Material',
  protocol_template: 'Protocol template',
  notebook_template: 'Notebook template',
  report: 'Report',
  study: 'Study',
  project: 'Project',
  dataset: 'Dataset',
  sheet: 'Sheet',
  pipeline: 'Pipeline',
  analysis: 'Analysis',
  plate_run: 'Plate run',
  shipment: 'Shipment',
  stocktake: 'Stocktake',
}

export function scanKindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? recordKindName(kind)
}

function toRecordTarget(row: RecordWire): ScanTarget {
  const kind =
    row.kind === 'sample' || row.kind === 'experiment' ? row.kind : 'record'

  const status = sampleStatus(row.status)

  return {
    id: row.id,
    identifier: row.identifier,
    title: row.title,
    kind,
    recordKind: row.kind,
    status,
    line: `${scanKindLabel(row.kind)} · ${status.label}`,
  }
}

function toInstrumentTarget(row: InstrumentWire): ScanTarget {
  return {
    id: row.id,
    identifier: row.display_id ?? row.id.slice(0, 8),
    title: row.name,
    kind: 'instrument',
    status: intakeHealth(row.intake_method),
    line: `Instrument · ${row.instrument_type}`,
  }
}

function toObjectTarget(object: ResolvedObject): ScanTarget {
  return {
    id: object.id,
    identifier: object.identifier,
    title: object.title,
    kind: 'object',
    objectKind: object.kind,
    status: { tone: 'none', label: scanKindLabel(object.kind) },
    line: scanKindLabel(object.kind),
  }
}

export interface ScanResolution {
  found: boolean
  code: string
  hit?: ScanTarget
  suggestions: ScanTarget[]
}

export interface ScanTargetHref {
  to: string
  params: Record<string, string>
}

export function scanTargetHref(target: ScanTarget): ScanTargetHref {
  switch (target.kind) {
    case 'sample':
      return { to: '/samples/$sampleId', params: { sampleId: target.id } }
    case 'instrument':
      return {
        to: '/instruments/$instrumentId',
        params: { instrumentId: target.id },
      }
    case 'experiment':
      return { to: '/experiments/$expId', params: { expId: target.id } }
    default:
      return { to: '/r/$identifier', params: { identifier: target.identifier } }
  }
}

export function scanTargetActionLabel(target: ScanTarget): string {
  switch (target.kind) {
    case 'sample':
      return 'Open sample'
    case 'instrument':
      return 'Open instrument'
    case 'experiment':
      return 'Open experiment'
    case 'object':
      return `Open ${scanKindLabel(target.objectKind ?? 'record').toLowerCase()}`
    default:
      return `Open ${scanKindLabel(target.recordKind ?? 'record').toLowerCase()}`
  }
}

export async function resolveScanCode(
  code: string,
  client: DataClient = notebookDataClient,
): Promise<ScanResolution> {
  const trimmed = code.trim()

  if (!trimmed) return { found: false, code: trimmed, suggestions: [] }
  await loadRecordKindNames(client)
  const exact = encodeURIComponent(trimmed)
  const fuzzy = encodeURIComponent(`*${trimmed}*`)

  const [exactRecords, exactInstruments, exactAliases] = await Promise.all([
    client.list<RecordWire>(
      'records',
      `?select=${RECORD_FIELDS}&identifier=eq.${exact}&limit=5`,
    ),
    client.list<InstrumentWire>(
      'instruments',
      `?select=${INSTRUMENT_FIELDS}&display_id=eq.${exact}&limit=5`,
    ),
    client.list<AliasWire>(
      'record_aliases',
      `?select=record_id,alias&alias=ilike.${exact}&limit=5`,
    ),
  ])

  const exactAliasTargets = await aliasTargets(client, exactAliases)

  const exactTargets = [
    ...exactRecords.map(toRecordTarget),
    ...exactInstruments.map(toInstrumentTarget),
    ...exactAliasTargets,
  ]

  if (exactTargets.length === 0) {
    const other = await resolveRegistryObject(client, trimmed)

    if (other) exactTargets.push(toObjectTarget(other))
  }

  if (exactTargets.length > 0) {
    return {
      found: true,
      code: trimmed,
      hit: exactTargets[0],
      suggestions: exactTargets.slice(1),
    }
  }

  const [fuzzyRecords, fuzzyInstruments, fuzzyAliases] = await Promise.all([
    client.list<RecordWire>(
      'records',
      `?select=${RECORD_FIELDS}&identifier=ilike.${fuzzy}&limit=8`,
    ),
    client.list<InstrumentWire>(
      'instruments',
      `?select=${INSTRUMENT_FIELDS}&display_id=ilike.${fuzzy}&limit=8`,
    ),
    client.list<AliasWire>(
      'record_aliases',
      `?select=record_id,alias&alias=ilike.${fuzzy}&limit=8`,
    ),
  ])

  const fuzzyAliasTargets = await aliasTargets(client, fuzzyAliases)

  const suggestions = [
    ...fuzzyRecords.map(toRecordTarget),
    ...fuzzyInstruments.map(toInstrumentTarget),
    ...fuzzyAliasTargets,
  ].slice(0, 5)

  return { found: false, code: trimmed, suggestions }
}

async function aliasTargets(
  client: DataClient,
  aliases: AliasWire[],
): Promise<ScanTarget[]> {
  if (aliases.length === 0) return []
  const ids = Array.from(new Set(aliases.map((a) => a.record_id)))

  const records = await listByIds(ids, (inList) =>
    client.list<RecordWire>(
      'records',
      `?select=${RECORD_FIELDS}&id=in.(${inList})`,
    ),
  )

  const byId = new Map(records.map((r) => [r.id, r]))
  const out: ScanTarget[] = []

  for (const alias of aliases) {
    const record = byId.get(alias.record_id)

    if (record)
      out.push({ ...toRecordTarget(record), matchedAlias: alias.alias })
  }

  return out
}
