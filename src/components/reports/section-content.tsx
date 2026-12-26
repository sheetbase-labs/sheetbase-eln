import { BlockPreview } from '#/components/notebook/block-preview'
import {
  chartSpec,
  frozenChart,
} from '#/components/notebook/scientific-payload'
import { ObjectLink } from '#/components/ui/object-link'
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
import { ChartRenderer } from '#/components/viz/chart-renderer'
import {
  materialiseFrozenChart,
  materialiseFrozenFacets,
} from '#/lib/chart-data'
import { analysisParts } from '#/lib/export/report-parts'
import { frozenSheetOf } from '#/lib/report-sheet'
import { frozenBlockOf } from '#/lib/reports'
import type { ReportSection } from '#/lib/reports'
import { COMPARISON_COLUMNS, reportComparison } from '#/lib/report-comparison'
import {
  CONCLUSION_VERDICT_LABELS,
  conclusionVerdictOf,
} from '#/lib/conclusion-block'
import { formatFrozenCell } from '#/lib/frozen-sheet-grid'
import type { FrozenSheetGrid } from '#/lib/frozen-sheet-grid'
import type { NotebookBlock } from '#/lib/notebook-data'
import { t } from '#/copy'
import { z } from 'zod'

const words = z.string().trim().catch('')

const VERDICT_TONE = {
  supported: 'ok',
  not_supported: 'bad',
  inconclusive: 'warn',
} as const

const NUMBER = /^[-–\d.,\s×⁰¹²³⁴⁵⁶⁷⁸⁹⁻<>±%]+$/

export function ResultTable({
  label,
  grid,
}: {
  label: string
  grid: FrozenSheetGrid
}) {
  const numeric = grid.columns.map((_, column) =>
    grid.rows.every((row) => !row[column] || NUMBER.test(row[column])),
  )

  const rows = grid.rows.map((cells, index) => ({
    key: grid.rowKeys?.[index] ?? `row ${index + 1}`,
    cells,
  }))

  return (
    <TableBox>
      <Table caption={label}>
        <TableHeader>
          <TableRow>
            {grid.columns.map((column, index) => (
              <TableHead
                key={column.id}
                align={numeric[index] ? 'right' : undefined}
                className="first:pl-3"
              >
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ key, cells }) => (
            <TableRow key={key}>
              {grid.columns.map((column, cell) => (
                <TableCell
                  key={column.id}
                  align={numeric[cell] ? 'right' : undefined}
                  className="first:pl-3"
                >
                  {cells[cell]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableBox>
  )
}

/** The chart as it was submitted, the same one the downloads draw. */
function ReportChart({
  title,
  block,
}: {
  title: string
  block: NotebookBlock
}) {
  const frozen = frozenChart.safeParse(block.payload.frozen)

  if (!frozen.success) return <BlockPreview block={block} frozen />

  const facets = materialiseFrozenFacets(frozen.data)

  return (
    <ChartRenderer
      plain
      title={title}
      spec={chartSpec.safeParse(block.payload.spec).data ?? null}
      materialised={materialiseFrozenChart(frozen.data)}
      frozen={frozen.data}
      facets={facets?.panels}
      facetTotal={facets?.total}
      plotHeight={280}
    />
  )
}

/** The numbers recorded when the experiment was submitted, never a fresh run. */
function AnalysisNumbers({
  label,
  recorded,
}: {
  label: string
  recorded: unknown
}) {
  return (
    <div className="flex flex-col gap-2">
      {analysisParts(recorded).map((part) =>
        part.kind === 'table' ? (
          <ResultTable
            key="numbers"
            label={label}
            grid={{
              columns: part.columns.map((column) => ({
                id: column,
                label: column,
              })),
              rows: part.rows,
              rowKeys: null,
            }}
          />
        ) : part.kind === 'note' ? (
          <p key={part.text} className="m-0 text-label text-fg-muted">
            {part.text}
          </p>
        ) : null,
      )}
    </div>
  )
}

function MetricLine({ block }: { block: NotebookBlock }) {
  const { label, value, unit, provenance } = block.payload

  return (
    <p className="m-0 text-prose">
      {words.parse(label)}{' '}
      <strong className="font-semibold">
        {formatFrozenCell(value)} {words.parse(unit)}
      </strong>
      {words.parse(provenance) ? (
        <span className="text-fg-muted"> ({words.parse(provenance)})</span>
      ) : null}
    </p>
  )
}

function ConclusionText({ block }: { block: NotebookBlock }) {
  const verdict = words.parse(block.payload.verdict)
    ? conclusionVerdictOf(block.payload.verdict)
    : null

  return (
    <div className="flex flex-col gap-1">
      <p className="m-0 text-prose">{words.parse(block.payload.text)}</p>
      <p className="m-0 flex flex-wrap items-center gap-x-2 text-label text-fg-muted">
        {verdict ? (
          <Status tone={VERDICT_TONE[verdict]}>
            {CONCLUSION_VERDICT_LABELS[verdict]}
          </Status>
        ) : null}
        {words.parse(block.payload.basis)}
      </p>
    </div>
  )
}

/** One row for each experiment: what was measured and what it showed. */
export function ComparisonTable({
  label,
  comparison,
}: {
  label: string
  comparison: unknown
}) {
  return (
    <TableBox>
      <Table caption={label}>
        <TableHeader>
          <TableRow>
            {COMPARISON_COLUMNS.map((column) => (
              <TableHead
                key={column.label}
                align={column.numeric ? 'right' : undefined}
                className="first:pl-3"
              >
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {reportComparison(comparison).map((row) => (
            <TableRow key={row.recordId}>
              <TableCell className="min-w-[150px] whitespace-normal py-2 align-top first:pl-3">
                <ObjectLink
                  kind="experiment"
                  id={row.recordId}
                  identifier={row.identifier}
                />{' '}
                {row.title}
              </TableCell>
              <TableCell className="whitespace-normal py-2 align-top">
                {row.measured}
              </TableCell>
              <TableCell align="right" className="py-2 align-top">
                {row.value}
              </TableCell>
              <TableCell className="py-2 align-top">
                {row.outcome ? (
                  <Status tone={VERDICT_TONE[row.outcome]}>
                    {CONCLUSION_VERDICT_LABELS[row.outcome]}
                  </Status>
                ) : null}
              </TableCell>
              <TableCell className="min-w-[200px] whitespace-normal py-2 align-top">
                {row.conclusion}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableBox>
  )
}

/** What an evidence section shows, drawn the way it reads in the document. */
export function SectionContent({ section }: { section: ReportSection }) {
  const block = frozenBlockOf(section)

  if (section.frozenPayload.comparison)
    return (
      <ComparisonTable
        label={section.title}
        comparison={section.frozenPayload.comparison}
      />
    )

  if (!block)
    return (
      <p className="m-0 text-body text-fg-muted">
        {t('projects.reports.section.sourceMissing')}
      </p>
    )

  switch (block.type) {
    case 'sheet': {
      const grid = frozenSheetOf(section)

      return grid ? (
        <ResultTable label={section.title} grid={grid} />
      ) : (
        <p className="m-0 text-body text-fg-muted">
          {t('projects.reports.section.sheetMissing')}
        </p>
      )
    }

    case 'chart':
      return <ReportChart title={section.title} block={block} />
    case 'analysis':
      return section.frozenPayload.analysisResult ? (
        <AnalysisNumbers
          label={section.title}
          recorded={section.frozenPayload.analysisResult}
        />
      ) : (
        <BlockPreview block={block} frozen />
      )
    case 'metric':
      return <MetricLine block={block} />
    case 'conclusion':
      return <ConclusionText block={block} />
    default:
      return <BlockPreview block={block} frozen />
  }
}
