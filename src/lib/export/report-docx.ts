import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'

import type { PdfFigure } from './chart-figure'
import { reportFooter } from './report-document'
import type { ReportDocument } from './report-document'
import { columnShares } from './report-parts'
import type {
  ReportPart,
  ReportPicture,
  ReportRun,
  ReportTable,
} from './report-parts'

export type DrawFigure = (figure: PdfFigure) => Promise<ReportPicture>

const GREY = '5D646F'
const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'D5D8DC' }
const NONE = { style: BorderStyle.NONE, size: 0, color: 'auto' }
const PAGE_WIDTH = 9638

function textRun(run: ReportRun): TextRun[] {
  return run.text.split('\n').map(
    (text, index) =>
      new TextRun({
        text,
        break: index > 0 ? 1 : undefined,
        bold: run.bold,
        italics: run.italic,
        superScript: run.raise === 'sup',
        subScript: run.raise === 'sub',
        font: run.code ? 'Courier New' : undefined,
      }),
  )
}

const runs = (list: ReportRun[]) => list.flatMap(textRun)

function wordTable(table: ReportTable): Table {
  const widths = columnShares(table).map((share) =>
    Math.round(share * PAGE_WIDTH),
  )

  const row = (cells: string[], head: boolean) =>
    new TableRow({
      tableHeader: head,
      cantSplit: true,
      children: table.columns.map(
        (_, column) =>
          new TableCell({
            width: { size: widths[column] ?? 0, type: WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            shading: head
              ? { type: ShadingType.CLEAR, fill: 'F5F6F7', color: 'auto' }
              : undefined,
            borders: { top: NONE, left: NONE, right: NONE, bottom: LINE },
            children: [
              new Paragraph({
                alignment: table.numeric[column]
                  ? AlignmentType.RIGHT
                  : AlignmentType.LEFT,
                children: [
                  new TextRun({
                    text: cells[column] ?? '',
                    bold: head,
                    size: 19,
                  }),
                ],
              }),
            ],
          }),
      ),
    })

  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    borders: {
      top: LINE,
      bottom: LINE,
      left: NONE,
      right: NONE,
      insideHorizontal: LINE,
      insideVertical: NONE,
    },
    rows: [
      row(table.columns, true),
      ...table.rows.map((cells) => row(cells, false)),
    ],
  })
}

const quiet = (text: string, bold = false) =>
  new TextRun({ text, bold, color: GREY, size: 18 })

const IMAGE_WIDTH = 620
const IMAGE_HEIGHT = 780

const image = (picture: ReportPicture, name: string, width: number) =>
  new Paragraph({
    keepNext: true,
    children: [
      new ImageRun({
        type: 'png',
        data: picture.png,
        transformation: {
          width: Math.round(width),
          height: Math.round((picture.height / picture.width) * width),
        },
        altText: { name, description: name, title: name },
      }),
    ],
  })

async function bodyPart(
  part: ReportPart,
  drawFigure: DrawFigure,
): Promise<Paragraph | Table> {
  switch (part.kind) {
    case 'text':
      return new Paragraph({
        spacing: { after: 120 },
        children: runs(part.runs),
      })
    case 'heading':
      return new Paragraph({
        heading: part.top ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
        children: runs(part.runs),
      })
    case 'item':
      return new Paragraph({
        spacing: { after: 40 },
        indent: { left: 360 * (part.depth + 1), hanging: 360 },
        tabStops: [{ type: 'left', position: 360 * (part.depth + 1) }],
        children: [new TextRun(`${part.marker}\t`), ...runs(part.runs)],
      })
    case 'quote':
      return new Paragraph({
        spacing: { after: 120 },
        indent: { left: 360 },
        border: { left: { ...LINE, size: 12, space: 10 } },
        children: runs(part.runs),
      })
    case 'code':
      return new Paragraph({
        spacing: { after: 120 },
        children: textRun({ text: part.text, code: true }),
      })
    case 'note':
      return new Paragraph({
        spacing: { after: 120 },
        children: [quiet(part.text)],
      })
    case 'caption':
      return new Paragraph({
        spacing: { before: 80, after: 120 },
        children: [
          ...(part.label ? [quiet(`${part.label}  `, true)] : []),
          quiet(part.text),
        ],
      })
    case 'figure': {
      const { title } = part.figure

      return image(
        await drawFigure(part.figure),
        title || 'Figure',
        IMAGE_WIDTH,
      )
    }

    case 'picture': {
      const { width, height } = part.picture

      return image(
        part.picture,
        part.name || 'Picture',
        Math.min(IMAGE_WIDTH, width, (IMAGE_HEIGHT / height) * width),
      )
    }

    case 'table':
      return wordTable(part)
  }
}

export async function renderReportDocx(
  doc: ReportDocument,
  drawFigure: DrawFigure,
): Promise<Uint8Array> {
  const bodies = await Promise.all(
    doc.sections.map((section) =>
      Promise.all(section.parts.map((part) => bodyPart(part, drawFigure))),
    ),
  )

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [new TextRun(doc.title)],
    }),
    ...(doc.subtitle
      ? [
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({ text: doc.subtitle, color: GREY, size: 24 }),
            ],
          }),
        ]
      : []),
    ...doc.sections.flatMap((section, index) => [
      ...(section.title
        ? [
            new Paragraph({
              heading: HeadingLevel.HEADING_1,
              children: [new TextRun(section.title)],
            }),
          ]
        : []),
      ...(bodies[index] ?? []),
    ]),
  ]

  const footer = { color: GREY, size: 16 }

  const file = new Document({
    title: doc.title,
    description: reportFooter(doc),
    styles: {
      default: { document: { run: { font: 'Calibri', size: 22 } } },
      paragraphStyles: [
        {
          id: 'Footer',
          name: 'footer',
          basedOn: 'Normal',
          run: { size: 16, color: GREY },
        },
        {
          id: 'Title',
          name: 'Title',
          basedOn: 'Normal',
          run: { bold: true, size: 44, color: '16181D' },
          paragraph: { spacing: { after: 80 } },
        },
        {
          id: 'Heading1',
          name: 'Heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { bold: true, size: 28, color: '16181D' },
          paragraph: { spacing: { before: 360, after: 100 }, keepNext: true },
        },
        {
          id: 'Heading2',
          name: 'Heading 2',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { bold: true, size: 23, color: '16181D' },
          paragraph: { spacing: { before: 160, after: 60 }, keepNext: true },
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                style: 'Footer',
                children: [
                  new TextRun({
                    text: `${reportFooter(doc)}  ·  page `,
                    ...footer,
                  }),
                  new TextRun({ children: [PageNumber.CURRENT], ...footer }),
                  new TextRun({ text: ' of ', ...footer }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    ...footer,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  })

  return new Uint8Array(await Packer.toBuffer(file))
}
