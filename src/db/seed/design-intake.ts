import { and, desc, eq } from 'drizzle-orm'

import type { ResolvedParser } from '#/lib/connectors/parser-resolution'
import * as schema from '../schema'
import { asShown } from './design-dates'
import { storeSeedBytes } from './design-file-bytes'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

const PROCESS = '00000000-0000-4000-8000-000000000300'
const GARETH = '00000000-0000-4000-8000-000000000310'
const DS_AMBR = '00000000-0000-4000-8000-000000000380'
const DS_YIELD = '00000000-0000-4000-8000-000000000381'
const DS_PRESSURE = '00000000-0000-4000-8000-0000000003f0'
const DS_DDPCR = '00000000-0000-4000-8000-0000000003f4'
const DS_AEX = '00000000-0000-4000-8000-0000000003f8'

const INS = (n: number) =>
  `00000000-0000-4000-8000-0000000003${(0xa0 + n).toString(16)}`

const AMBR = '00000000-0000-4000-8000-0000000003e1'
const PR01 = '00000000-0000-4000-8000-0000000003e0'

interface Intake {
  instrumentId: string
  key: string
  parser: string
  format: 'csv' | 'xlsx' | 'json'
  datasetId: string

  signature?: ResolvedParser['signature']

  imports: Array<{
    at: string
    status: 'committed' | 'failed'

    error?: string
  }>

  /** What the instrument wrote, one line for each reading. */
  lines: (at: Date, failed: boolean) => string[]
}

const DAY = (n: number, time: string) => {
  const d = new Date('2026-09-25T00:00:00+01:00')
  d.setDate(d.getDate() - n)

  return `${d.toISOString().slice(0, 10)}T${time}+01:00`
}

const day = (at: Date) => asShown(at.toISOString().slice(0, 10))

const INTAKES: Intake[] = [
  {
    instrumentId: AMBR,
    key: 'ambr_250_csv',
    parser: 'Ambr 250 CSV v2.1',
    format: 'csv',
    datasetId: DS_AMBR,
    lines: (at) => [
      'Vessel,Date,VCD (1e6/mL),Viability (%),Glucose (g/L),pH',
      ...[1, 2, 3, 4, 5, 6].map(
        (v) =>
          `V${v},${day(at)},${(8 + v * 1.7).toFixed(1)},${(97 - v * 0.4).toFixed(1)},${(2.2 + v * 0.3).toFixed(1)},7.0${v}`,
      ),
    ],
    imports: [6, 5, 4, 3, 2, 1, 0].map((n) => ({
      at: DAY(n, '09:12:00'),
      status: 'committed' as const,
    })),
  },
  {
    instrumentId: PR01,
    key: 'pr_01_webhook',
    parser: 'CLARIOstar results v1.4',
    format: 'json',
    datasetId: DS_YIELD,
    lines: (at) => [
      JSON.stringify({
        instrument: 'PR-01',
        measuredOn: day(at),
        wavelength: 450,
        wells: [
          { well: 'G1', sample: 'SMP-2249', od: 1.312 },
          { well: 'G2', sample: 'SMP-2249', od: 1.287 },
          { well: 'A12', sample: 'BLANK', od: 0.052 },
        ],
      }),
    ],
    imports: [{ at: DAY(0, '10:11:00'), status: 'committed' }],
  },
  {
    instrumentId: INS(4),
    key: 'akta_csv',
    parser: 'ÄKTA run export v1.0',
    format: 'csv',
    datasetId: DS_AEX,
    lines: () => [
      'Fraction,Volume (mL),UV 260 (mAU),UV 280 (mAU),Conductivity (mS/cm)',
      'A1,1.0,12.4,10.1,5.2',
      'A2,2.0,184.0,142.6,11.8',
      'A3,3.0,96.3,80.4,18.9',
    ],
    imports: [{ at: DAY(14, '10:00:00'), status: 'committed' }],
  },
  {
    instrumentId: INS(5),
    key: 'vicell_csv',
    parser: 'Vi-CELL BLU export v1.2',
    format: 'csv',
    datasetId: DS_AMBR,
    lines: (at) => [
      'Sample,Date,Viable cells (1e6/mL),Viability (%),Diameter (um)',
      `AMB-25-118 V1,${day(at)},21.4,94.8,16.2`,
      `AMB-25-118 V2,${day(at)},22.1,95.3,16.0`,
    ],
    imports: [{ at: DAY(1, '16:30:00'), status: 'committed' }],
  },
  {
    instrumentId: INS(7),
    key: 'tb_02_csv',
    parser: 'TB-02 CSV',
    format: 'csv',
    datasetId: DS_YIELD,
    signature: { requiredHeaders: ['sample', 'turbidity', 'dilution'] },
    lines: (_at, failed) => [
      failed ? 'Sample,NTU,Dil' : 'Sample,Turbidity,Dilution',
      'SMP-2249,12.4,5',
      'SMP-2251,13.1,5',
    ],
    imports: [
      { at: DAY(1, '16:04:00'), status: 'committed' },
      {
        at: DAY(0, '09:58:00'),
        status: 'failed',
        error:
          'The file doesn’t have the columns TB-02 CSV needs (sample, turbidity, dilution).',
      },
    ],
  },
  {
    instrumentId: INS(9),
    key: 'qx600_csv',
    parser: 'QX600 export v1.1',
    format: 'csv',
    datasetId: DS_DDPCR,
    lines: () => [
      'Well,Sample,Target,Copies/uL,Positives,Accepted droplets',
      'A01,SMP-2188,ITR,412,6120,17840',
      'B01,SMP-2232,ITR,655,8815,18102',
      'C01,NTC,ITR,0.1,2,17995',
    ],
    imports: [{ at: DAY(1, '14:00:00'), status: 'committed' }],
  },
  {
    instrumentId: INS(11),
    key: 'pl_8_csv',
    parser: 'PL-8 log v1.0',
    format: 'csv',
    datasetId: DS_PRESSURE,
    lines: () => [
      'Time (min),P1,P2',
      '0,0.08,0.02',
      '5,0.14,0.02',
      '10,0.21,0.03',
    ],
    imports: [
      {
        at: DAY(7, '11:00:00'),
        status: 'failed',
        error: 'Column "Pressure (bar)" not found',
      },
    ],
  },
]

export async function seedDesignIntake(db: Db) {
  for (const intake of INTAKES) {
    const present = await db
      .select({ id: schema.instruments.id })
      .from(schema.instruments)
      .where(eq(schema.instruments.id, intake.instrumentId))

    if (!present.length) continue

    const existing = await db
      .select({ id: schema.parsers.id })
      .from(schema.parsers)
      .where(
        and(
          eq(schema.parsers.workspaceId, PROCESS),
          eq(schema.parsers.key, intake.key),
        ),
      )

    if (existing.length) continue

    const [parser] = await db
      .insert(schema.parsers)
      .values({
        workspaceId: PROCESS,
        instrumentId: intake.instrumentId,
        key: intake.key,
        name: intake.parser,
        format: intake.format,
        createdByUserId: GARETH,
      })
      .returning({ id: schema.parsers.id })

    const [version] = await db
      .insert(schema.parserVersions)
      .values({
        workspaceId: PROCESS,
        parserId: parser.id,
        version: 1,
        status: 'approved',
        signature: intake.signature ?? {},
        validatedAt: new Date(DAY(30, '09:00:00')),
        approvedByUserId: GARETH,
        approvedAt: new Date(DAY(30, '09:30:00')),
        createdByUserId: GARETH,
      })
      .returning({ id: schema.parserVersions.id })

    // The newest first, as many as there are imports to tie to one each.
    const snapshots = await db
      .select({ id: schema.datasetVersions.id })
      .from(schema.datasetVersions)
      .where(eq(schema.datasetVersions.datasetId, intake.datasetId))
      .orderBy(desc(schema.datasetVersions.createdAt))
      .limit(intake.imports.length)

    for (const [n, entry] of intake.imports.entries()) {
      const at = new Date(entry.at)

      const snapshot =
        snapshots.at(intake.imports.length - 1 - n) ?? snapshots.at(-1)

      const bytes = Buffer.from(
        `${intake.lines(at, entry.status === 'failed').join('\n')}\n`,
      )

      const storageKey = `${PROCESS}/intake/${intake.key}-${n}`
      const { checksum } = await storeSeedBytes(db, storageKey, bytes)

      const [file] = await db
        .insert(schema.datasetImportFiles)
        .values({
          workspaceId: PROCESS,
          datasetId: intake.datasetId,
          filename: asShown(
            `${intake.key}_${at.toISOString().slice(0, 10)}.${intake.format}`,
          ),
          mediaType: intake.format === 'json' ? 'application/json' : 'text/csv',
          byteSize: BigInt(bytes.length),
          checksum,
          storageKey,
          format: intake.format,
          status: entry.status === 'failed' ? 'failed' : 'parsed',
          parseError:
            entry.status === 'failed'
              ? (entry.error ?? 'The file could not be read')
              : null,
          createdByUserId: GARETH,
          createdAt: at,
        })
        .returning({ id: schema.datasetImportFiles.id })

      await db.insert(schema.datasetImports).values({
        workspaceId: PROCESS,
        datasetId: intake.datasetId,
        instrumentId: intake.instrumentId,
        parserId: parser.id,
        parserVersionId: version.id,
        fileId: file.id,
        status: entry.status,
        errorDetail:
          entry.status === 'failed'
            ? (entry.error ?? 'The file could not be read')
            : null,
        snapshotVersionId: entry.status === 'committed' ? snapshot?.id : null,
        idempotencyKey: `design-intake:${intake.key}:${n}`,
        createdByUserId: GARETH,
        createdAt: at,
        updatedAt: at,
      })
    }
  }
}
