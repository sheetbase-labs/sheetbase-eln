export const EXPORT_PRESETS = {
  notebook: { width: 720, height: 420, scale: 1 },
  presentation: { width: 1280, height: 720, scale: 2 },
  publication: { width: 1800, height: 1200, scale: 3 },
} as const

export type ExportPresetId = keyof typeof EXPORT_PRESETS

export interface FigureExportSettings {
  format: 'svg' | 'png'
  width: number
  height: number
  scale: number
  background: 'opaque' | 'transparent'
  includeProvenance: boolean
}

export const DEFAULT_FIGURE_EXPORT: FigureExportSettings = {
  format: 'svg',
  width: 720,
  height: 420,
  scale: 2,
  background: 'opaque',
  includeProvenance: true,
}

export function serialiseChartSvg(
  svgEl: SVGSVGElement | null,
  settings: FigureExportSettings,
  comment?: string,
): string {
  if (!svgEl) return '<!-- Sheetbase: no chart rendered at export time -->'
  // SAFETY: cloneNode(true) of an SVGSVGElement returns an SVGSVGElement; the DOM

  const clone = svgEl.cloneNode(true) as SVGSVGElement
  clone.setAttribute('width', String(settings.width))
  clone.setAttribute('height', String(settings.height))
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('viewBox', `0 0 ${settings.width} ${settings.height}`)

  if (settings.background === 'opaque') {
    clone.style.background = '#ffffff'
  }

  const serialised = new XMLSerializer().serializeToString(clone)
  const prefix = comment ? `${comment}\n` : ''

  return `${prefix}${serialised}`
}

export function svgContainsFigure(svg: string): boolean {
  return svg.includes('<svg') && !svg.includes('no chart rendered')
}

export async function rasteriseSvgToPng(
  svg: string,
  settings: FigureExportSettings,
): Promise<Blob> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- The `finally` below revokes this URL on both the success and failure paths.
  const url = URL.createObjectURL(blob)

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('SVG rasterisation failed'))
      img.src = url
    })

    const canvas = document.createElement('canvas')
    canvas.width = Math.round(settings.width * settings.scale)
    canvas.height = Math.round(settings.height * settings.scale)
    const ctx = canvas.getContext('2d')

    if (!ctx) throw new Error('Canvas is unavailable')

    if (settings.background === 'opaque') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }

    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)

    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) =>
          result ? resolve(result) : reject(new Error('PNG encoding failed')),
        'image/png',
      )
    })

    return png
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function copySvgToClipboard(svg: string): Promise<boolean> {
  try {
    await globalThis.navigator.clipboard.writeText(svg)

    return true
  } catch {
    return false
  }
}

export interface FigureProvenanceMethod {
  id: string
  version: number
  label: string
  runner: string
}

export interface FigureProvenanceCheck {
  id: string
  status: string
  detail: string
}

export interface FigureProvenanceStamp {
  kind: string
  datasetId: string | null
  versionId: string | null

  configVersion: number

  exportedAt: string

  method?: FigureProvenanceMethod
  checks?: FigureProvenanceCheck[]
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeXmlComment(text: string): string {
  return text.replace(/--/g, '—')
}

export function buildFigureProvenanceLine(
  stamp: FigureProvenanceStamp,
): string {
  const parts: string[] = ['Sheetbase']

  if (stamp.datasetId) parts.push(`Dataset ${stamp.datasetId.slice(0, 8)}`)

  if (stamp.versionId) parts.push(`Version ${stamp.versionId.slice(0, 8)}`)
  else if (stamp.datasetId) parts.push('live')

  if (!stamp.datasetId && !stamp.versionId) parts.push(stamp.kind)
  parts.push(`config v${stamp.configVersion}`)

  if (stamp.method) parts.push(`${stamp.method.id} v${stamp.method.version}`)
  parts.push(`Exported ${stamp.exportedAt}`)

  return parts.join(' · ')
}

export function presetFigureExport(
  preset: ExportPresetId,
  overrides?: Partial<FigureExportSettings>,
): FigureExportSettings {
  const dims = EXPORT_PRESETS[preset]

  return {
    ...DEFAULT_FIGURE_EXPORT,
    width: dims.width,
    height: dims.height,
    scale: dims.scale,
    ...overrides,
  }
}

export function stampFigureSvg(
  svg: string,
  stamp: FigureProvenanceStamp,
  opts?: { includeProvenance?: boolean },
): string {
  if (opts?.includeProvenance === false) return svg
  const line = buildFigureProvenanceLine(stamp)
  const comment = `<!-- ${escapeXmlComment(line)} -->`

  const footer =
    `<text x="12" y="20" font-size="11" fill="#5D646F" ` +
    `font-family="Inter, sans-serif" data-sheetbase-provenance="true">${escapeXml(line)}</text>`

  const withComment = `${comment}\n${svg}`
  const closeAt = withComment.lastIndexOf('</svg>')

  if (closeAt < 0) return withComment

  return `${withComment.slice(0, closeAt)}${footer}${withComment.slice(closeAt)}`
}

export function buildDataExportHeaderLines(
  stamp: FigureProvenanceStamp,
): string[] {
  const lines = [
    `# ${buildFigureProvenanceLine(stamp)}`,
    `# kind: ${stamp.kind}`,
    `# dataset_id: ${stamp.datasetId ?? 'none'}`,
    `# dataset_version_id: ${stamp.versionId ?? 'live'}`,
    `# config_version: ${stamp.configVersion}`,
    `# exported_at: ${stamp.exportedAt}`,
  ]

  if (stamp.method) {
    lines.push(
      `# method: ${stamp.method.id} v${stamp.method.version} — ${stamp.method.label}`,
    )
    lines.push(`# method_runner: ${stamp.method.runner}`)
  }

  for (const check of stamp.checks ?? [])
    lines.push(`# check: ${check.id} ${check.status} — ${check.detail}`)

  return lines
}

function csvEscapeCell(value: string | number | null): string {
  if (value === null) return ''
  const text = String(value)

  return /[",\n#]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function serialiseRepresentationCsv(input: {
  columns: string[]
  rows: Array<Array<string | number | null>>
  stamp: FigureProvenanceStamp
}): string {
  const header = buildDataExportHeaderLines(input.stamp).join('\n')

  const body = [
    input.columns.map(csvEscapeCell).join(','),
    ...input.rows.map((row) => row.map(csvEscapeCell).join(',')),
  ].join('\n')

  return `${header}\n${body}\n`
}
