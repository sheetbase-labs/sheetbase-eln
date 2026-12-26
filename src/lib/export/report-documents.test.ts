// @vitest-environment node

import { extractText } from 'unpdf'
import { describe, expect, it } from 'vitest'

import type { PdfFigure } from './chart-figure'
import { figurePng } from './figure-png.server'
import {
  missingSheets,
  reportDocument,
  reportFileName,
  reportInputs,
  sheetKey,
} from './report-document'
import { renderReport } from './render-report.server'
import { renderReportDocx } from './report-docx'

const sheet = {
  blockId: 'sheet-1',
  instanceId: 'instance-1',
  instanceRevision: 1,
  instanceState: {},
  composedGrid: {
    columns: [
      { id: 'load', label: 'Load' },
      { id: 'flux', label: 'Flux (LMH)' },
    ],
    rows: [
      ['300 L/m²', 39.1],
      ['400 L/m²', 34.7],
    ],
  },
}

const figure: PdfFigure = {
  title: 'Flux by load',
  kind: 'xy',
  connect: true,
  xLabel: 'Load (L/m²)',
  yLabel: 'Flux (LMH)',
  series: [
    {
      label: 'Run <1>',
      color: '#006EDC',
      points: [
        { x: 300, y: 39.1 },
        { x: 400, y: 34.7 },
        { x: 500, y: 32.2 },
      ],
    },
  ],
  hlines: [{ value: 30, label: 'Target' }],
  note: null,
}

function section<Payload extends object, Rest extends object>(
  title: string,
  frozenPayload: Payload,
  rest?: Rest,
) {
  return {
    sectionId: title,
    title,
    description: null,
    sourceRevisionId: 'revision-1',
    sourceRef: { recordIdentifier: 'EXP-2002', revisionVersion: 1 },
    frozenPayload,
    ...rest,
  }
}

const inputs = reportInputs({
  reportVersion: 3,
  documentIdentifier: 'RPT-0001',
  title: 'Titre & co',
  subtitle: 'Two loads',
  sections: [
    section(
      'Summary',
      {},
      {
        description:
          'Flux held **above target** at ≤ 500 L/m².\n\n- Titre 7.6 × 10¹¹ vg/mL\n- No fouling',
        sourceRevisionId: null,
        sourceRef: {},
      },
    ),
    section('Flux', {
      block: { id: 'sheet-1', type: 'sheet', payload: {} },
      sheet,
    }),
    section('Best flux', {
      block: {
        id: 'm',
        type: 'metric',
        payload: { label: 'Best flux', value: '39.1', unit: 'LMH' },
      },
    }),
    section('Conclusion', {
      block: {
        id: 'c',
        type: 'conclusion',
        payload: {
          text: 'Use 300.',
          verdict: 'supported',
          basis: 'Three runs',
        },
      },
    }),
    section('Chart', { block: { id: 'chart-1', type: 'chart', payload: {} } }),
    section(
      'Compared',
      {
        comparison: {
          rows: [
            {
              recordId: 'r',
              identifier: 'EXP-2002',
              title: 'TFF load',
              measured: 'Best flux',
              value: '39.1',
              unit: 'LMH',
              verdict: 'not_supported',
              conclusion: 'Stay at 300.',
            },
          ],
        },
      },
      { sourceRef: {} },
    ),
  ],
})

const info = {
  checksum: 'abcdef0123456789'.repeat(4),
  generatedAt: '2026-11-23T10:00:00Z',
}

const document = reportDocument(inputs, info, {
  figures: new Map([['chart-1', figure]]),
})

const kinds = (index: number) =>
  document.sections[index]?.parts.map((part) => part.kind)

const EXPECTED = [
  'Titre & co',
  '300 L/m²',
  '39.1',
  'Best flux',
  'Use 300.',
  'Supported',
  'Not supported',
  'Stay at 300.',
  'From EXP-2002, version 1',
]

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('report documents', () => {
  it('holds the table, value, chart and conclusion each section shows', () => {
    expect(kinds(0)).toEqual(['text', 'item', 'item'])
    expect(kinds(1)).toEqual(['table', 'caption'])
    expect(kinds(2)).toEqual(['text', 'caption'])
    expect(kinds(3)).toEqual(['text', 'note', 'caption'])
    expect(kinds(4)).toEqual(['figure', 'caption'])
    expect(kinds(5)).toEqual(['table', 'caption'])
    expect(document.sections[1]?.parts[0]).toMatchObject({
      columns: ['Load', 'Flux (LMH)'],
      rows: [
        ['300 L/m²', '39.1'],
        ['400 L/m²', '34.7'],
      ],
      numeric: [false, true],
    })
  })

  it('numbers tables and figures in the order they appear', () => {
    const labels = document.sections.flatMap((s) =>
      s.parts.flatMap((part) =>
        part.kind === 'caption' && part.label ? [part.label] : [],
      ),
    )

    expect(labels).toEqual(['Table 1', 'Figure 1', 'Table 2'])
  })

  it('finds the table of a report made before sections kept it', () => {
    const old = reportInputs({
      title: 'Old',
      sections: [
        section('Flux', {
          block: { id: 'sheet-1', type: 'sheet', payload: {} },
        }),
      ],
    })

    expect(missingSheets(old)).toEqual([
      { revisionId: 'revision-1', blockId: 'sheet-1' },
    ])
    expect(missingSheets(inputs)).toEqual([])

    const found = reportDocument(old, info, {
      sheets: new Map([[sheetKey('revision-1', 'sheet-1'), sheet]]),
    })

    expect(found.sections[0]?.parts[0]).toMatchObject({ kind: 'table' })
  })

  it('prints every result in the PDF', async () => {
    const bytes = await renderReport(document, 'pdf')

    const { text } = await extractText(new Uint8Array(bytes), {
      mergePages: true,
    })

    for (const value of EXPECTED) expect(text).toContain(value)
    expect(text).toContain('≤')
    expect(text).toContain('Target')
  })

  it('puts every result in the web page, escaped, with the chart drawn', async () => {
    const html = decode(await renderReport(document, 'html'))

    for (const value of EXPECTED)
      expect(html).toContain(value.replace('&', '&amp;'))
    expect(html).toContain('<strong>above target</strong>')
    expect(html).toContain('<svg')
    expect(html).toContain('Run &lt;1&gt;')
    expect(html).not.toContain('Run <1>')
  })

  it('writes a Word file with the chart as a picture', async () => {
    const drawn: string[] = []

    const docx = await renderReportDocx(document, async (item) => {
      drawn.push(item.title)

      return figurePng(item)
    })

    expect(decode(docx.slice(0, 2))).toBe('PK')
    expect(drawn).toEqual(['Flux by load'])

    const { png, width, height } = await figurePng(figure)

    expect(decode(png.slice(1, 4))).toBe('PNG')
    expect(width / height).toBeGreaterThan(2)
  })

  it('prints what was written in the report as it reads on the page', async () => {
    const written = reportInputs({
      title: 'Written',
      sections: [
        section(
          'Kept for search',
          {},
          {
            sourceRevisionId: null,
            sourceRef: {},
            content: {
              type: 'rich_text',
              payload: {
                doc: {
                  type: 'doc',
                  content: [
                    {
                      type: 'heading',
                      attrs: { level: 2 },
                      content: [{ type: 'text', text: 'Why we ran it' }],
                    },
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: 'To choose a load.' }],
                    },
                  ],
                },
              },
            },
          },
        ),
        section(
          '',
          {},
          {
            sectionId: 'photo',
            sourceRevisionId: null,
            sourceRef: {},
            content: {
              type: 'file',
              payload: { displayName: 'gel.png', caption: 'Gel, day 3' },
            },
          },
        ),
      ],
    })

    const picture = await figurePng(figure)

    const made = reportDocument(written, info, {
      pictures: new Map([['photo', picture]]),
    })

    expect(made.sections.map(({ title }) => title)).toEqual(['', ''])
    expect(made.sections[0]?.parts[0]).toMatchObject({
      kind: 'heading',
      top: true,
    })
    expect(made.sections[1]?.parts.map(({ kind }) => kind)).toEqual([
      'picture',
      'note',
    ])

    const html = decode(await renderReport(made, 'html'))

    expect(html).toContain('<h2>Why we ran it</h2>')
    expect(html).toContain('src="data:image/png;base64,')
    expect(html).not.toContain('Kept for search')

    const { text } = await extractText(
      new Uint8Array(await renderReport(made, 'pdf')),
      { mergePages: true },
    )

    expect(text).toContain('Why we ran it')
    expect(text).toContain('Gel, day 3')
    expect(decode((await renderReport(made, 'docx')).slice(0, 2))).toBe('PK')

    // A picture that can't be opened is named instead.
    expect(reportDocument(written, info).sections[1]?.parts).toEqual([
      { kind: 'note', text: 'gel.png. Gel, day 3' },
    ])
  })

  it('names files from the identifier', () => {
    expect(reportFileName('REP 0001/x', 2, 'docx')).toBe('REP-0001-x-v2.docx')
  })
})
