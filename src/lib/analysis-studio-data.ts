import { z } from 'zod'

import { createDataClient, DataClientError } from './data-client'
import type { DataClient } from './data-client'
import { serializeDrawnChart } from '#/lib/chart-svg-serializer'
import {
  fetchDatasetSummaries,
  datasetExplorerDataClient,
} from './dataset-explorer-data'
import { chartUsedFieldIds, SCI_ANALYSIS_ROW_LIMIT } from './chart-data'
import { isDuplicateLinkError } from './scientific-records'
import type { CanonicalDatasetSource } from './chart-data'
import { filterRowsByFlags } from './dataset-flags'
import type { DatasetValueFlag } from './dataset-flags'
import {
  validateChartSpec,
  materialiseChart,
  materialiseFacetedCharts,
  formatScientific,
} from './chart-spec'
import type {
  ChartColumn,
  ChartRow,
  ChartSpec,
  FacetedResult,
  MaterialisedChart,
  Transformation,
} from './chart-spec'
import { applyTransformations as applyVisualisationTransforms } from './visualisation-pipeline'

export type { FacetedResult }

export const ANALYSIS_MAX_FILTERS = 8
export const ANALYSIS_MAX_TRANSFORMATIONS = 4
export const ANALYSIS_MAX_RESULT_ROWS = SCI_ANALYSIS_ROW_LIMIT

export const analysisStudioDataClient = createDataClient()

export const analysisStudioQueryKeys = {
  views: ['analysis-views'] as const,
  datasets: ['analysis-datasets'] as const,
  view: (id: string) => ['analysis-view', id] as const,
  sourceStatus: (id: string) => ['analysis-view', id, 'source-status'] as const,
  citations: (id: string) => ['analysis-view', id, 'citations'] as const,
}

export interface SourceRevision {
  datasetId: string

  schemaVersionNumber: number

  revision: number
}

export function captureSourceRevisions(
  sources: CanonicalDatasetSource[],
  spec: ChartSpec,
): SourceRevision[] {
  const byId = new Map(sources.map((s) => [s.datasetId, s]))

  return spec.datasets.map((ref) => {
    const source = byId.get(ref.datasetId)

    return {
      datasetId: ref.datasetId,
      schemaVersionNumber: source?.schemaVersionNumber ?? 0,
      revision: source?.revision ?? 0,
    }
  })
}

export function detectStaleSources(
  stored: SourceRevision[],
  sources: CanonicalDatasetSource[],
): string | null {
  const byId = new Map(sources.map((s) => [s.datasetId, s]))

  for (const rev of stored) {
    const source = byId.get(rev.datasetId)

    if (!source) {
      return `Dataset ${rev.datasetId.slice(0, 8)} is no longer available.`
    }

    if (source.schemaVersionNumber !== rev.schemaVersionNumber) {
      return `Dataset "${source.name}" moved to schema v${source.schemaVersionNumber} (saved against v${rev.schemaVersionNumber}).`
    }

    if (source.revision !== rev.revision) {
      return `Dataset "${source.name}" was revised (r${rev.revision} → r${source.revision}) since this view was saved.`
    }
  }

  return null
}

export type AnalysisSourceStatus = 'current' | 'stale' | 'removed'

export interface AnalysisSourceState {
  datasetId: string
  datasetName: string
  displayId: string | null
  pinned: { schemaVersionNumber: number; revision: number }
  live: { schemaVersionNumber: number; revision: number } | null
  status: AnalysisSourceStatus
  detail: string
}

export interface AnalysisViewSourceStatus {
  viewId: string
  displayId: string | null
  name: string
  version: number
  state: 'current' | 'stale'
  staleCount: number
  removedCount: number
  sources: AnalysisSourceState[]

  citedByCount: number

  citedByLockedCount: number

  acknowledged: {
    at: string
    actorUserId: string
    viewVersion: number
    revisions: SourceRevision[]
  } | null
}

export interface AnalysisViewCitation {
  linkId: string
  sourceRecordId: string
  identifier: string
  title: string
  recordStatus: string
  linkedAt: string
  locked: boolean
  lockedAt: string | null
  signed: boolean
  signedAt: string | null
  signerUserId: string | null
}

export type AnalysisSourceResolution = 'keep' | 'update'

export interface ResolveAnalysisViewSourcesInput {
  viewId: string

  expectedVersion: number
  resolution: AnalysisSourceResolution

  justification?: string | null
}

export interface ResolveAnalysisViewSourcesResult {
  resolution: AnalysisSourceResolution
  state: 'current' | 'stale'
  acknowledged: boolean
  version: number
  revisions: SourceRevision[]
}

export async function fetchAnalysisViewSourceStatus(
  client: DataClient,
  viewId: string,
): Promise<AnalysisViewSourceStatus> {
  return client.rpc<AnalysisViewSourceStatus>('analysis_view_source_status', {
    p_view_id: viewId,
  })
}

export async function fetchAnalysisViewCitations(
  client: DataClient,
  viewId: string,
): Promise<AnalysisViewCitation[]> {
  return client.rpc<AnalysisViewCitation[]>('analysis_view_citations', {
    p_view_id: viewId,
  })
}

export async function resolveAnalysisViewSources(
  client: DataClient,
  input: ResolveAnalysisViewSourcesInput,
): Promise<ResolveAnalysisViewSourcesResult> {
  return client.rpc<ResolveAnalysisViewSourcesResult>(
    'resolve_analysis_view_sources',
    {
      p_view_id: input.viewId,
      p_expected_version: input.expectedVersion,
      p_resolution: input.resolution,
      p_justification: input.justification ?? null,
    },
  )
}

export interface AnalysisViewWire {
  id: string
  workspace_id: string
  owner_user_id: string
  name: string
  display_id: string | null
  version: number

  charts: ChartSpec[]
  source_revisions: SourceRevision[]
  export_settings: ExportSettings | null
  created_at: string
  updated_at: string
}

export interface ExportSettings {
  format: 'json' | 'csv' | 'svg' | 'png'
  width: number
  height: number
  theme: 'light' | 'dark'
  includeProvenance: boolean
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  format: 'png',
  width: 1280,
  height: 720,
  theme: 'light',
  includeProvenance: true,
}

export interface SaveAnalysisViewInput {
  id?: string
  name: string
  charts: ChartSpec[]
  source_revisions: SourceRevision[]
  export_settings: ExportSettings | null
}

export async function fetchAnalysisViews(
  client: DataClient = analysisStudioDataClient,
): Promise<AnalysisViewWire[]> {
  return client.list<AnalysisViewWire>(
    'analysis_views',
    '?order=updated_at.desc',
  )
}

export async function createAnalysisView(
  client: DataClient,
  input: SaveAnalysisViewInput,
  workspaceId: string,
  userId: string,
): Promise<AnalysisViewWire> {
  const created = await client.insert<AnalysisViewWire | AnalysisViewWire[]>(
    'analysis_views',
    {
      workspace_id: workspaceId,
      owner_user_id: userId,
      name: input.name,
      charts: input.charts,
      source_revisions: input.source_revisions,
      export_settings: input.export_settings,
    },
  )

  return Array.isArray(created) ? created[0] : created
}

export async function updateAnalysisView(
  client: DataClient,
  id: string,
  input: SaveAnalysisViewInput,
): Promise<AnalysisViewWire> {
  const updated = await client.patch<AnalysisViewWire>(
    'analysis_views',
    `?id=eq.${encodeURIComponent(id)}`,
    {
      name: input.name,
      charts: input.charts,
      source_revisions: input.source_revisions,
      export_settings: input.export_settings,
    },
  )

  if (updated.length === 0) {
    throw new DataClientError(
      'analysis_view_missing',
      'This view no longer exists — it was deleted, or you can no longer see it. Saving again creates a new view.',
      404,
    )
  }

  return updated[0]
}

export async function saveAnalysisView(
  client: DataClient,
  input: SaveAnalysisViewInput,
  workspaceId: string,
  userId: string,
): Promise<AnalysisViewWire> {
  if (input.id) {
    return updateAnalysisView(client, input.id, input)
  }

  return createAnalysisView(client, input, workspaceId, userId)
}

export async function recordAnalysisCitation(
  client: Pick<DataClient, 'rpc'>,
  sourceRecordId: string,
  view: Pick<AnalysisViewWire, 'display_id'>,
): Promise<void> {
  if (!view.display_id) return

  try {
    await client.rpc('create_record_link', {
      p_source_record_id: sourceRecordId,
      p_target_kind: 'analysis',
      p_target_identifier: view.display_id,
      p_link_type: 'analysis',
      p_target_record_id: null,
    })
  } catch (error) {
    if (!isDuplicateLinkError(error)) throw error
  }
}

export async function deleteAnalysisView(
  client: DataClient,
  id: string,
): Promise<void> {
  await client.remove('analysis_views', `?id=eq.${encodeURIComponent(id)}`)
}

const analysisSpecCountsSchema = z
  .object({
    filters: z.array(z.unknown()),
    transformations: z.array(z.unknown()),
  })
  .partial()

export function validateAnalysisSpec(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A persisted or pasted spec is diagnosed as it is; requiring callers to prevalidate would move the same errors behind a different contract.
  spec: unknown,
  resultRowCount = 0,
): { ok: true } | { ok: false; errors: string[] } {
  const specErrors = validateChartSpec(spec)
  const errors = specErrors.map((e) => `${e.field ?? 'spec'}: ${e.message}`)
  const counts = analysisSpecCountsSchema.safeParse(spec).data
  const filterCount = counts?.filters?.length ?? 0
  const transformationCount = counts?.transformations?.length ?? 0

  if (filterCount > ANALYSIS_MAX_FILTERS) {
    errors.push(
      `At most ${ANALYSIS_MAX_FILTERS} filters are allowed in an analysis view.`,
    )
  }

  if (transformationCount > ANALYSIS_MAX_TRANSFORMATIONS) {
    errors.push(
      `At most ${ANALYSIS_MAX_TRANSFORMATIONS} transformations are allowed.`,
    )
  }

  if (resultRowCount > ANALYSIS_MAX_RESULT_ROWS) {
    errors.push(
      `Result set (${resultRowCount} rows) exceeds the ${ANALYSIS_MAX_RESULT_ROWS}-row analysis limit. Filter or aggregate the data before plotting.`,
    )
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true }
}

export function applyTransformations<Row extends Record<string, unknown>>(
  rows: Row[],
  transformations: readonly Transformation[],
  spec: ChartSpec,
): ChartRow[] {
  return applyVisualisationTransforms(rows, transformations, spec).rows
}

export function materialiseAnalysisChart<Row extends Record<string, unknown>>(
  spec: ChartSpec,
  columns: ChartColumn[],
  rows: Row[],
  flags: readonly DatasetValueFlag[] = [],
): MaterialisedChart {
  const chartRows =
    flags.length === 0
      ? rows
      : filterRowsByFlags(rows, flags, chartUsedFieldIds(spec))

  return materialiseChart(spec, columns, chartRows)
}

export function materialiseAnalysisFacets<Row extends Record<string, unknown>>(
  spec: ChartSpec,
  columns: ChartColumn[],
  rows: Row[],
  flags: readonly DatasetValueFlag[] = [],
): FacetedResult {
  const chartRows =
    flags.length === 0
      ? rows
      : filterRowsByFlags(rows, flags, chartUsedFieldIds(spec))

  return materialiseFacetedCharts(spec, columns, chartRows)
}

export interface ExportProvenance {
  viewName: string
  viewId: string | null
  viewVersion: number | null
  exportedAt: string
  exportedBy: string
  sourceRevisions: SourceRevision[]
  spec: ChartSpec
}

export function buildExportProvenance(
  view: { name: string; id: string | null; version: number | null },
  user: { id: string; name: string },
  sourceRevisions: SourceRevision[],
  spec: ChartSpec,
): ExportProvenance {
  return {
    viewName: view.name,
    viewId: view.id,
    viewVersion: view.version,
    exportedAt: new Date().toISOString(),
    exportedBy: user.name,
    sourceRevisions,
    spec,
  }
}

export function exportViewJson(
  spec: ChartSpec,
  settings: ExportSettings,
  provenance: ExportProvenance | null,
): string {
  const document = {
    format: 'sheetbase-analysis-view',
    formatVersion: 1,
    settings: {
      format: settings.format,
      width: settings.width,
      height: settings.height,
      theme: settings.theme,
      includeProvenance: settings.includeProvenance,
    },
    spec,
    provenance: settings.includeProvenance ? provenance : null,
  }

  return JSON.stringify(document, null, 2)
}

export function exportDataCsv(
  materialised: MaterialisedChart,
  provenance: ExportProvenance | null = null,
): string {
  const lines: string[] = []

  if (provenance) {
    const version =
      provenance.viewVersion === null ? '' : ` v${provenance.viewVersion}`

    const view = `${provenance.viewName}${
      provenance.viewId ? ` (${provenance.viewId.slice(0, 8)})` : ''
    }${version}`

    const sources = provenance.sourceRevisions
      .map((revision) => revision.datasetId.slice(0, 8))
      .join(', ')

    lines.push(
      '# Sheetbase Analysis Studio export',
      `# view: ${view.replace(/\s+/g, ' ')}`,
      `# exported by ${provenance.exportedBy} at ${provenance.exportedAt}`,
      `# sources: ${sources || 'none'}`,
    )
  }

  lines.push(['series', 'x', 'y', 'yError'].join(','))

  for (const s of materialised.series) {
    for (const p of s.points) {
      lines.push(
        [
          csvField(s.label),
          csvField(p.x === null ? '' : formatScientific(p.x)),
          csvField(p.y === null ? '' : formatScientific(p.y)),
          csvField(
            p.yError === null || p.yError === undefined
              ? ''
              : formatScientific(p.yError),
          ),
        ].join(','),
      )
    }
  }

  return lines.join('\n')
}

function csvField(value: string): string {
  if (value === '') return ''

  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }

  return value
}

function resolveThemeDeclarations(
  svg: string,
  theme: 'light' | 'dark',
): string {
  if (typeof document === 'undefined') return ''
  const names = new Set<string>(['--surface'])

  for (const match of svg.matchAll(/var\(\s*(--[a-z0-9-]+)/gi))
    names.add(match[1])
  const probe = document.createElement('div')
  probe.className =
    theme === 'dark' ? 'sheetbase-scope dark' : 'sheetbase-scope'
  probe.style.cssText =
    'position:absolute;visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe)
  const rootComputed = getComputedStyle(document.documentElement)
  const declarations: string[] = []

  for (const name of names) {
    const value =
      computed.getPropertyValue(name).trim() ||
      rootComputed.getPropertyValue(name).trim()

    if (value) declarations.push(`${name}:${value}`)
  }

  probe.remove()

  return declarations.join(';')
}

const CAPTION_FONT_SIZE = 12
const CAPTION_LINE_HEIGHT = 16
const CAPTION_PADDING = 12

const CAPTION_GLYPH_RATIO = 0.55

export function wrapCaption(caption: string, width: number): string[] {
  const maxChars = Math.max(
    8,
    Math.floor(
      (width - 2 * CAPTION_PADDING) / (CAPTION_FONT_SIZE * CAPTION_GLYPH_RATIO),
    ),
  )

  const lines: string[] = []

  for (const paragraph of caption.trim().split(/\r?\n/)) {
    let line = ''

    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > maxChars) {
        lines.push(line)
        line = word
      } else {
        line = line ? `${line} ${word}` : word
      }
    }

    if (line) lines.push(line)
  }

  return lines
}

export function captionBlockHeight(
  caption: string | undefined,
  width: number,
): number {
  if (!caption?.trim()) return 0
  const lines = wrapCaption(caption, width).length

  return lines === 0 ? 0 : lines * CAPTION_LINE_HEIGHT + 2 * CAPTION_PADDING
}

export function exportChartSvg(
  svgEl: SVGSVGElement | null,
  settings: ExportSettings,
  provenance: ExportProvenance | null,

  caption?: string,
): string {
  if (!svgEl) {
    return `<!-- Sheetbase Analysis Studio: no chart rendered at export time -->`
  }

  const routed = svgEl.parentElement
    ? serializeDrawnChart(svgEl.parentElement)
    : undefined

  const base = routed ?? new XMLSerializer().serializeToString(svgEl)
  const parsed = new DOMParser().parseFromString(base, 'image/svg+xml')
  const root = parsed.documentElement
  const extra = captionBlockHeight(caption, settings.width)
  const totalHeight = settings.height + extra
  root.setAttribute('width', String(settings.width))
  root.setAttribute('height', String(totalHeight))

  root.setAttribute('viewBox', `0 0 ${settings.width} ${totalHeight}`)
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const svgNamespace = 'http://www.w3.org/2000/svg'
  const declarations = resolveThemeDeclarations(base, settings.theme)

  if (declarations) {
    const style = parsed.createElementNS(svgNamespace, 'style')
    style.textContent = `:root{${declarations}}`
    root.insertBefore(style, root.firstChild)
  }

  const background = parsed.createElementNS(svgNamespace, 'rect')
  background.setAttribute('x', '0')
  background.setAttribute('y', '0')
  background.setAttribute('width', String(settings.width))
  background.setAttribute('height', String(totalHeight))
  background.setAttribute('fill', 'var(--surface, #ffffff)')
  root.insertBefore(background, root.firstChild)

  if (extra > 0 && caption) {
    const text = parsed.createElementNS(svgNamespace, 'text')
    text.setAttribute('data-figure-caption', 'true')
    text.setAttribute('x', String(CAPTION_PADDING))
    text.setAttribute('font-size', String(CAPTION_FONT_SIZE))
    text.setAttribute('fill', 'var(--fg, #1a1a1a)')
    wrapCaption(caption, settings.width).forEach((line, index) => {
      const span = parsed.createElementNS(svgNamespace, 'tspan')
      span.setAttribute('x', String(CAPTION_PADDING))
      span.setAttribute(
        'y',
        String(
          settings.height +
            CAPTION_PADDING +
            CAPTION_FONT_SIZE +
            index * CAPTION_LINE_HEIGHT,
        ),
      )
      span.textContent = line
      text.appendChild(span)
    })
    root.appendChild(text)
  }

  const serialised = new XMLSerializer().serializeToString(root)

  const comment =
    settings.includeProvenance && provenance
      ? `\n<!-- Sheetbase Analysis Studio export\nview: ${provenance.viewName}${provenance.viewId ? ` (${provenance.viewId.slice(0, 8)})` : ''} v${provenance.viewVersion ?? '?'}\nexported by ${provenance.exportedBy} at ${provenance.exportedAt}\nsources: ${provenance.sourceRevisions.map((r) => r.datasetId.slice(0, 8)).join(', ')}\n-->\n`
      : ''

  return `${comment}${serialised}`
}

export { fetchDatasetSummaries, datasetExplorerDataClient }
