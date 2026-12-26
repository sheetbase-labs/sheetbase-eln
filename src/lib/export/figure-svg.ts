import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { Color, PDFFont } from 'pdf-lib'

import type { PdfFigure } from './chart-figure'
import { drawFigure, figureHeight } from './figure-draw'
import type { FigureSurface } from './figure-draw'

export const FIGURE_WIDTH = 480

function hex(color: Color | undefined): string {
  if (color?.type !== 'RGB') return 'none'

  return `#${[color.red, color.green, color.blue]
    .map((part) =>
      Math.round(Math.min(Math.max(part, 0), 1) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const n = (value: number | undefined) => Number((value ?? 0).toFixed(2))

/** Takes the drawing calls a PDF page takes, and keeps them as SVG. */
class SvgSurface implements FigureSurface {
  readonly parts: string[] = []

  constructor(readonly height: number) {}

  private y(value: number | undefined): number {
    return n(this.height - (value ?? 0))
  }

  private push(tag: string, attributes: Record<string, string | number>) {
    this.parts.push(
      `<${tag} ${Object.entries(attributes)
        .map(([key, value]) => `${key}="${value}"`)
        .join(' ')}/>`,
    )
  }

  drawLine: FigureSurface['drawLine'] = (o) =>
    this.push('line', {
      x1: n(o.start.x),
      y1: this.y(o.start.y),
      x2: n(o.end.x),
      y2: this.y(o.end.y),
      stroke: hex(o.color),
      'stroke-width': o.thickness ?? 1,
      'stroke-dasharray': o.dashArray?.join(' ') ?? 'none',
    })

  drawRectangle: FigureSurface['drawRectangle'] = (o = {}) => {
    const low = Math.min(o.y ?? 0, (o.y ?? 0) + (o.height ?? 0))
    const height = Math.abs(o.height ?? 0)

    this.push('rect', {
      x: n(o.x),
      y: this.y(low + height),
      width: n(o.width),
      height: n(height),
      fill: hex(o.color),
      'fill-opacity': o.opacity ?? 1,
      stroke: hex(o.borderColor),
      'stroke-width': o.borderWidth ?? 0,
    })
  }

  drawCircle: FigureSurface['drawCircle'] = (o = {}) =>
    this.push('circle', {
      cx: n(o.x),
      cy: this.y(o.y),
      r: o.size ?? 1,
      fill: hex(o.color),
      stroke: hex(o.borderColor),
      'stroke-width': o.borderWidth ?? 0,
    })

  drawSvgPath: FigureSurface['drawSvgPath'] = (path, o = {}) =>
    this.push('path', {
      d: path,
      transform: `translate(${n(o.x)} ${this.y(o.y)})`,
      fill: hex(o.color),
    })

  drawText: FigureSurface['drawText'] = (value, o = {}) => {
    const x = n(o.x)
    const y = this.y(o.y)

    const turn = o.rotate
      ? ` transform="rotate(${-o.rotate.angle} ${x} ${y})"`
      : ''

    this.parts.push(
      `<text x="${x}" y="${y}" font-size="${o.size ?? 10}" fill="${hex(o.color)}"${turn}>${escapeXml(value)}</text>`,
    )
  }
}

let measuring: Promise<PDFFont> | undefined

function measuringFont(): Promise<PDFFont> {
  measuring ??= PDFDocument.create().then((pdf) =>
    pdf.embedFont(StandardFonts.Helvetica),
  )

  return measuring
}

/** The figure the PDF prints, as an SVG for a web page or a Word file. */
export async function figureSvg(
  figure: PdfFigure,
  width = FIGURE_WIDTH,
): Promise<string> {
  const height = figureHeight(figure)
  const surface = new SvgSurface(height)

  drawFigure(surface, await measuringFont(), figure, {
    x: 0,
    y: 0,
    width,
    height,
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, Helvetica, Arial, sans-serif" role="img" aria-label="${escapeXml(figure.title)}">${surface.parts.join('')}</svg>`
}
