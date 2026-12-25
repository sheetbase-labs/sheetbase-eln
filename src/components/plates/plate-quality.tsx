import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Stat, StatList } from '#/components/ui/stat-list'
import { Status } from '#/components/ui/status'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { t } from '#/copy'
import type { PlateAnalysis } from '#/lib/plate-assay'
import type { PlateRunRow } from '#/lib/plate-runs'

import { fmt, qcTone } from './plates-shared'

function edgeText(edge: PlateAnalysis['edge']): string {
  if (edge.differencePct === null) return t('plates.qc.edgeUnknown')

  return edge.flagged
    ? t('plates.qc.edgeFlagged', { pct: fmt(Math.abs(edge.differencePct), 2) })
    : t('plates.qc.edgeNone')
}

function QcChecks({ qc }: { qc: PlateAnalysis['qc'] }) {
  if (qc.checks.length === 0)
    return (
      <p className="m-0 text-label text-fg-muted">
        {t('plates.qc.noControls')}
      </p>
    )

  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-label">
      {qc.checks.map((c) => (
        <li key={c.id} className="flex items-center gap-2">
          <Status tone={qcTone(c.status)}>
            {t(`plates.qc.status.${c.status}`)}
          </Status>
          <span className="text-fg-muted">
            {t(`plates.qc.checks.${c.id}`, { limit: fmt(c.limit) })}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A plate read off a standard curve has one check and one control, so its
 * quality is a line under the plate rather than a card beside it.
 */
export function PlateQualityLine({ analysis }: { analysis: PlateAnalysis }) {
  const { blank } = analysis.qc

  return (
    <section
      aria-label={t('plates.qc.title')}
      className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 text-label"
    >
      <QcChecks qc={analysis.qc} />
      {blank.n > 0 ? (
        <span className="num text-fg-muted">
          {t('plates.qc.blankLine', {
            mean: fmt(blank.mean),
            sd: fmt(blank.sd),
            count: blank.n,
          })}
          {blank.cv === null
            ? null
            : ` · ${t('plates.qc.cv')} ${fmt(blank.cv, 2)}%`}
        </span>
      ) : null}
      <span className="text-fg-muted">{edgeText(analysis.edge)}</span>
    </section>
  )
}

function QcFigures({
  results: a,
}: {
  results: NonNullable<PlateRunRow['results']>
}) {
  const qc = a.qc
  const curve = a.quantify?.curve ?? null

  return a.quantify ? (
    <StatList className="gap-y-2">
      <Stat
        size="section"
        label={t('features.plateRuns.quantify.r2')}
        value={fmt(curve?.r2 ?? null, 3) || '—'}
      />
      <Stat
        size="section"
        label={t('features.plateRuns.quantify.standards')}
        value={String(curve?.points.length ?? 0) || '—'}
      />
    </StatList>
  ) : (
    <StatList className="gap-y-2">
      <Stat
        size="section"
        label={
          <span title={t('plates.qc.zPrimeHint')}>{t('plates.qc.zPrime')}</span>
        }
        value={fmt(qc.zPrime, 3) || '—'}
      />
      <Stat
        size="section"
        label={t('plates.qc.ssmd')}
        value={fmt(qc.ssmd === null ? null : Math.abs(qc.ssmd), 3) || '—'}
      />
      <Stat
        size="section"
        label={t('plates.qc.signalToBackground')}
        value={fmt(qc.signalToBackground, 3) || '—'}
      />
      <Stat
        size="section"
        label={t('plates.qc.signalToNoise')}
        value={fmt(qc.signalToNoise, 3) || '—'}
      />
    </StatList>
  )
}

/** Controls, separation and checks for a plate judged against controls. */
export function QcCard({ run }: { run: PlateRunRow }) {
  const a = run.results

  if (!a) return null
  const qc = a.qc

  const rows: Array<[string, typeof qc.positive]> = a.quantify
    ? [[t('plates.qc.blank'), qc.blank]]
    : [
        [t('plates.qc.positive'), qc.positive],
        [t('plates.qc.negative'), qc.negative],
        [t('plates.qc.blank'), qc.blank],
      ]

  return (
    <Card
      tone="plain"
      padding="lg"
      className="flex flex-col gap-3 border-border-subtle"
    >
      <SectionHeading
        level="group"
        action={
          <Status tone={qcTone(qc.status)}>
            {t(`plates.qc.status.${qc.status}`)}
          </Status>
        }
      >
        {t('plates.qc.title')}
      </SectionHeading>
      <QcFigures results={a} />
      <TableBox>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead />
              <TableHead align="right">{t('plates.qc.wells')}</TableHead>
              <TableHead align="right">{t('plates.qc.mean')}</TableHead>
              <TableHead align="right">{t('plates.qc.sd')}</TableHead>
              <TableHead align="right">{t('plates.qc.cv')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([name, s]) => (
              <TableRow key={name}>
                <TableCell>{name}</TableCell>
                <TableCell align="right" className="num">
                  {s.n}
                </TableCell>
                <TableCell align="right" className="num">
                  {fmt(s.mean)}
                </TableCell>
                <TableCell align="right" className="num">
                  {fmt(s.sd)}
                </TableCell>
                <TableCell align="right" className="num">
                  {s.cv !== null ? `${fmt(s.cv, 2)}%` : ''}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
      <QcChecks qc={qc} />
      <div className="flex flex-col gap-0.5 text-label">
        <span className="font-medium">{t('plates.qc.edgeTitle')}</span>
        <span className="text-fg-muted">{edgeText(a.edge)}</span>
      </div>
    </Card>
  )
}
