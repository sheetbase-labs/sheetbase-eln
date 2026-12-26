import { PDFDocument, rgb } from 'pdf-lib'
import type { PDFImage, PDFPage } from 'pdf-lib'

import { safeText } from '#/lib/client-portal-pdf'
import { drawFigure, figureHeight } from './figure-draw'
import { drawPdfLine, embedPdfFonts, lineWidth, wrapRuns } from './pdf-text'
import type { PdfFonts } from './pdf-text'
import { reportFooter } from './report-document'
import type { ReportDocument, ReportDocumentSection } from './report-document'
import { columnShares } from './report-parts'
import type {
  ReportPart,
  ReportPicture,
  ReportRun,
  ReportTable,
} from './report-parts'

const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN = 60
const FLOOR = MARGIN + 24
const WIDTH = PAGE_W - MARGIN * 2
const INDENT = 18

const ink = rgb(0.09, 0.1, 0.12)
const muted = rgb(0.36, 0.39, 0.44)
const rule = rgb(0.86, 0.87, 0.89)
const tint = rgb(0.96, 0.965, 0.97)

interface TextOptions {
  size?: number
  bold?: boolean
  color?: ReturnType<typeof rgb>
  indent?: number
  after?: number
}

class Pages {
  page: PDFPage
  y = PAGE_H - MARGIN
  readonly pictures = new Map<ReportPicture, PDFImage>()

  constructor(
    readonly pdf: PDFDocument,
    readonly fonts: PdfFonts,
  ) {
    this.page = pdf.addPage([PAGE_W, PAGE_H])
  }

  /** Starts a new page when what comes next doesn't fit on this one. */
  ensure(height: number): boolean {
    if (this.y - height >= FLOOR) return false
    this.page = this.pdf.addPage([PAGE_W, PAGE_H])
    this.y = PAGE_H - MARGIN

    return true
  }

  text(runs: ReportRun[], options: TextOptions = {}): void {
    const { size = 10.5, bold, color = ink, indent = 0, after = 6 } = options
    const leading = size * 1.42

    const lines = wrapRuns(runs, this.fonts, {
      size,
      bold,
      width: WIDTH - indent,
    })

    for (const line of lines) {
      this.ensure(leading)
      drawPdfLine(this.page, line, {
        x: MARGIN + indent,
        y: this.y - size,
        size,
        color,
      })
      this.y -= leading
    }

    this.y -= after
  }

  line(y = this.y): void {
    this.page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_W - MARGIN, y },
      thickness: 0.5,
      color: rule,
    })
  }

  table(table: ReportTable): void {
    const size = table.columns.length > 7 ? 7.5 : 9
    const leading = size * 1.3
    const widths = columnShares(table).map((share) => share * WIDTH)

    const layout = (cells: string[], bold: boolean) => {
      const lines = widths.map((width, column) =>
        wrapRuns([{ text: cells[column] ?? '' }], this.fonts, {
          size,
          bold,
          width: width - 12,
        }),
      )

      return {
        lines,
        height: Math.max(...lines.map((cell) => cell.length)) * leading + 9,
      }
    }

    const draw = (
      { lines, height }: ReturnType<typeof layout>,
      head: boolean,
    ) => {
      if (head)
        this.page.drawRectangle({
          x: MARGIN,
          y: this.y - height,
          width: WIDTH,
          height,
          color: tint,
        })

      let x = MARGIN

      lines.forEach((cell, column) => {
        const width = widths[column] ?? 0

        cell.forEach((line, index) =>
          drawPdfLine(this.page, line, {
            x: table.numeric[column]
              ? x + width - 6 - lineWidth(line, size)
              : x + 6,
            y: this.y - 4 - size - index * leading,
            size,
            color: ink,
          }),
        )
        x += width
      })

      this.y -= height
      this.line()
    }

    const head = layout(table.columns, true)
    const rows = table.rows.map((row) => layout(row, false))

    this.ensure(head.height + (rows[0]?.height ?? 0))
    draw(head, true)

    for (const row of rows) {
      if (this.ensure(row.height)) draw(head, true)
      draw(row, false)
    }

    this.y -= 6
  }

  /** A heading that starts a section, kept with what follows it. */
  title(runs: ReportRun[], room = 84): void {
    this.y -= 14
    this.ensure(room)
    this.text(runs, { size: 14, bold: true, after: 4 })
  }

  async embedPictures(parts: readonly ReportPart[]): Promise<void> {
    await Promise.all(
      parts.map(async (part) => {
        if (part.kind !== 'picture') return
        this.pictures.set(
          part.picture,
          await this.pdf.embedPng(part.picture.png),
        )
      }),
    )
  }

  picture(picture: ReportPicture): void {
    const image = this.pictures.get(picture)

    if (!image) return
    const { width, height } = picture

    // A picture of 96 dots to the inch, no wider or taller than the page.
    const scale = Math.min(
      0.75,
      WIDTH / width,
      (PAGE_H - MARGIN - FLOOR - 24) / height,
    )

    this.ensure(height * scale + 6)
    this.page.drawImage(image, {
      x: MARGIN,
      y: this.y - height * scale,
      width: width * scale,
      height: height * scale,
    })
    this.y -= height * scale + 6
  }

  part(part: ReportPart): void {
    switch (part.kind) {
      case 'text':
        return this.text(part.runs)
      case 'heading':
        if (part.top) return this.title(part.runs)
        this.ensure(48)
        this.y -= 4

        return this.text(part.runs, { size: 11.5, bold: true, after: 3 })
      case 'item': {
        const indent = INDENT * (part.depth + 1)

        this.ensure(15)
        drawPdfLine(
          this.page,
          wrapRuns([{ text: part.marker }], this.fonts, {
            size: 10.5,
            width: INDENT * 2,
          })[0] ?? [],
          {
            x: MARGIN + indent - INDENT + 3,
            y: this.y - 10.5,
            size: 10.5,
            color: muted,
          },
        )

        return this.text(part.runs, { indent, after: 2 })
      }

      case 'quote':
        return this.text(part.runs, { indent: INDENT, color: muted })
      case 'code':
        return this.text([{ text: part.text, code: true }], { size: 9 })
      case 'note':
        return this.text([{ text: part.text }], { size: 9, color: muted })
      case 'caption':
        return this.text(
          [
            ...(part.label ? [{ text: `${part.label}  `, bold: true }] : []),
            { text: part.text },
          ],
          { size: 9, color: muted },
        )
      case 'figure': {
        const height = figureHeight(part.figure)

        this.ensure(height + 6)
        drawFigure(this.page, this.fonts.regular, part.figure, {
          x: MARGIN,
          y: this.y - height,
          width: WIDTH,
          height,
        })
        this.y -= height + 6

        return
      }

      case 'picture':
        return this.picture(part.picture)
      case 'table':
        return this.table(part)
    }
  }
}

async function drawSections(
  pages: Pages,
  sections: readonly ReportDocumentSection[],
): Promise<void> {
  await pages.embedPictures(sections.flatMap(({ parts }) => parts))

  for (const { title, parts } of sections) {
    if (title)
      pages.title([{ text: title }], parts[0]?.kind === 'figure' ? 240 : 84)
    else pages.y -= 4

    for (const part of parts) pages.part(part)
  }
}

/** Adds a report's sections to a document that has its own first page. */
export async function appendReportSections(
  pdf: PDFDocument,
  sections: readonly ReportDocumentSection[],
): Promise<void> {
  await drawSections(new Pages(pdf, await embedPdfFonts(pdf)), sections)
}

export async function renderReportPdf(
  doc: ReportDocument,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()

  pdf.setTitle(safeText(doc.title))
  pdf.setSubject(safeText(reportFooter(doc)))
  pdf.setProducer('Sheetbase')

  const made = doc.generatedAt ? new Date(doc.generatedAt) : new Date(0)

  pdf.setCreationDate(made)
  pdf.setModificationDate(made)

  const pages = new Pages(pdf, await embedPdfFonts(pdf))

  pages.text([{ text: doc.title }], { size: 21, bold: true, after: 4 })

  if (doc.subtitle)
    pages.text([{ text: doc.subtitle }], { size: 12, color: muted })

  pages.y -= 4
  pages.line()
  pages.y -= 4

  await drawSections(pages, doc.sections)

  const footer = safeText(reportFooter(doc))
  const all = pdf.getPages()
  const { regular } = pages.fonts

  all.forEach((page, index) => {
    const label = `Page ${index + 1} of ${all.length}`

    page.drawLine({
      start: { x: MARGIN, y: MARGIN },
      end: { x: PAGE_W - MARGIN, y: MARGIN },
      thickness: 0.5,
      color: rule,
    })
    page.drawText(footer, {
      x: MARGIN,
      y: MARGIN - 14,
      size: 8,
      font: regular,
      color: muted,
    })
    page.drawText(label, {
      x: PAGE_W - MARGIN - regular.widthOfTextAtSize(label, 8),
      y: MARGIN - 14,
      size: 8,
      font: regular,
      color: muted,
    })
  })

  return pdf.save()
}
