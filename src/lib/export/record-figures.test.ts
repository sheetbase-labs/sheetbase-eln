// @vitest-environment node
import { PDFDocument, PDFPage, StandardFonts } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { emptyChartSpec } from '#/lib/visualisation-presets'
import { drawFigure } from './figure-draw'
import { buildRecordFigures } from './record-figures'

vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/test')
  vi.stubEnv(
    'FORMULA_DATABASE_URL',
    'postgresql://test:test@localhost:5432/test',
  )
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-at-least-thirty-two-characters')
  vi.stubEnv('PGRST_JWT_SECRET', 'test-jwt-secret-at-least-thirty-two-chars')
})

const DATASET = '11111111-1111-4111-8111-111111111111'
const VERSION = '22222222-2222-4222-8222-222222222222'
const DAY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'
const VCD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02'
const VESSEL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03'

const ROWS = ['V01', 'V02', 'V04', 'V03'].map((vessel, index) => ({
  rowId: `row-${index}`,
  values: { [DAY]: 1, [VCD]: index + 1, [VESSEL]: vessel },
}))

function signedBlock(chartStyle?: number) {
  const chart = {
    ...emptyChartSpec(DATASET),
    type: 'scatter',
    fields: {
      ...emptyChartSpec(DATASET).fields,
      x: { fieldId: DAY },
      y: { fieldId: VCD },
      series: { fieldId: VESSEL },
    },
  }

  const frozen = {
    revisionId: null,
    frozenAt: '2026-12-01T10:00:00Z',
    frozenByUserId: 'user-1',
    exclusionPolicy: 'include_flagged',
    definition: {
      definitionVersion: 1,
      kind: 'chart',
      datasets: [{ datasetId: DATASET }],
      chart,
    },
    definitionName: 'VCD by day',
    definitionVersion: 1,
    columns: [
      { fieldId: DAY, label: 'Day', logicalType: 'decimal' },
      { fieldId: VCD, label: 'VCD', logicalType: 'decimal' },
      { fieldId: VESSEL, label: 'Vessel', logicalType: 'category' },
    ],
    datasetProvenance: [
      {
        datasetId: DATASET,
        datasetVersionId: VERSION,
        schemaVersionNumber: 1,
        sourceDatasetRevision: 1,
        rowCount: ROWS.length,
        checksum: 'abc',
      },
    ],
  }

  return [
    {
      id: 'b1',
      type: 'analysis',
      payload: {
        title: 'VCD',
        frozen: chartStyle ? { ...frozen, chartStyle } : frozen,
      },
    },
  ]
}

const drawn = z.object({
  color: z.object({ red: z.number(), green: z.number(), blue: z.number() }),
})

const hex = (color: z.infer<typeof drawn>['color']) =>
  `#${[color.red, color.green, color.blue]
    .map((part) =>
      Math.round(part * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase()

/** The series names in order, and how many colours the PDF drew them in. */
async function pdfLook(chartStyle?: number) {
  const figure = (
    await buildRecordFigures(signedBlock(chartStyle), 'token')
  ).get('b1')

  if (!figure) throw new Error('no figure drawn')
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  const colours = new Set<string>()

  for (const method of [
    'drawCircle',
    'drawSquare',
    'drawRectangle',
    'drawSvgPath',
  ] as const)
    vi.spyOn(PDFPage.prototype, method).mockImplementation(
      (...args: unknown[]) => {
        const options = drawn.safeParse(args.at(-1))

        if (options.success) colours.add(hex(options.data.color))
      },
    )
  drawFigure(page, await doc.embedFont(StandardFonts.Helvetica), figure, {
    x: 0,
    y: 0,
    width: 400,
    height: 200,
  })

  return { names: figure.series.map((s) => s.label), colours: [...colours] }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a signed chart in the PDF', () => {
  it('keeps the look it was signed with, and a later one matches the page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ rows: ROWS, totalCount: ROWS.length })),
    )

    expect(await pdfLook()).toEqual({
      names: ['V01', 'V02', 'V04', 'V03'],
      colours: ['#00A3BB', '#006EDC', '#5D646F'],
    })
    expect(await pdfLook(2)).toEqual({
      names: ['V01', 'V02', 'V03', 'V04'],
      colours: ['#00A3BB', '#006EDC', '#5D646F', '#9B61EA'],
    })
  })
})
