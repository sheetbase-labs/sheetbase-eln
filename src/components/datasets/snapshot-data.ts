import { z } from 'zod'
import type {
  DatasetVersionChange,
  DatasetVersionCitations,
  DatasetVersionRetention,
  DatasetVersionSource,
  DatasetVersionSummary,
} from '#/lib/dataset-explorer-data'
import { formatDate } from '#/lib/format-date'
import type { Tone } from '#/components/ui/status'
import { now as appNow } from '#/lib/clock'

export type SnapshotVersion = DatasetVersionSummary

export interface SnapshotRetentionView {
  label: string
  tone: Tone
  detail: string
  policy: string
}

export function describeRetentionPolicy(
  retention: DatasetVersionRetention | null | undefined,
): string {
  const policy = retention?.policy

  if (!policy) {
    return 'Workspace retention policy was not reported for this snapshot.'
  }

  return `Snapshots cited by a signed record are kept for ${policy.citedYears} years; uncited snapshots lose their rows ${policy.uncitedYears} years after the dataset is archived.`
}

export function describeSnapshotRetention(
  retention: DatasetVersionRetention | null | undefined,
): SnapshotRetentionView {
  const policy = describeRetentionPolicy(retention)
  const keptUntil = formatDate(retention?.keptUntil ?? null)

  switch (retention?.reason) {
    case 'cited_by_signed_record':
      return {
        label: 'Kept',
        tone: 'ok',
        detail: `Cited by a signed record; retained until ${keptUntil}.`,
        policy,
      }
    case 'kept':
      return {
        label: 'Kept',
        tone: 'ok',
        detail: `Kept by hand until ${keptUntil}.`,
        policy,
      }
    case 'uncited_after_archive':
      return {
        label: 'Prunable',
        tone: 'warn',
        detail: `Uncited after archive; its rows are eligible for removal after ${keptUntil}.`,
        policy,
      }
    case 'active':
      return {
        label: 'Active',
        tone: 'progress',
        detail: 'The dataset is active; no removal is scheduled.',
        policy,
      }
    default:
      return {
        label: 'Unknown',
        tone: 'none',
        detail: 'Retention state was not reported for this snapshot.',
        policy,
      }
  }
}

export function isSnapshotPrunable(
  retention: DatasetVersionRetention | null | undefined,
): boolean {
  return retention?.reason === 'uncited_after_archive'
}

export interface SnapshotPruneWarning {
  versionId: string
  label: string

  dueAt: string | null

  overdue: boolean

  title: string

  detail: string
}

export function describePruneWarning(
  version: Pick<
    SnapshotVersion,
    'id' | 'label' | 'retention' | 'rowsRemovedAt'
  >,
  now: Date = appNow(),
): SnapshotPruneWarning | null {
  if (version.rowsRemovedAt || !isSnapshotPrunable(version.retention))
    return null
  const dueAt = version.retention.keptUntil
  const overdue = dueAt ? new Date(dueAt).getTime() <= now.getTime() : false

  const title = overdue
    ? `${version.label} is overdue for row removal (was due ${formatDate(dueAt)}).`
    : `${version.label} is due for row removal on ${formatDate(dueAt)}.`

  return {
    versionId: version.id,
    label: version.label,
    dueAt,
    overdue,
    title,
    detail: 'It isn’t cited by a signed record. Keep it if you still need it.',
  }
}

export function mostUrgentPruneWarning(
  versions: readonly SnapshotVersion[],
  now: Date = appNow(),
): SnapshotPruneWarning | null {
  const warnings = versions.flatMap((version) => {
    const warning = describePruneWarning(version, now)

    return warning === null ? [] : [warning]
  })

  if (warnings.length === 0) return null

  const dueTime = (warning: SnapshotPruneWarning) =>
    warning.dueAt ? new Date(warning.dueAt).getTime() : Number.POSITIVE_INFINITY

  warnings.sort((a, b) => dueTime(a) - dueTime(b))

  return warnings[0]
}

export interface SnapshotTombstoneView {
  label: 'Rows removed'
  tone: Tone

  removedAt: string

  detail: string

  rule: string

  why: string
}

export function isSnapshotTombstone(
  version: Pick<SnapshotVersion, 'rowsRemovedAt'> | null | undefined,
): boolean {
  return Boolean(version?.rowsRemovedAt)
}

export function describeSnapshotTombstone(
  version: Pick<SnapshotVersion, 'rowsRemovedAt' | 'retention'>,
): SnapshotTombstoneView {
  const removedAt = formatDate(version.rowsRemovedAt)
  const policy = version.retention.policy

  return {
    label: 'Rows removed',
    tone: 'stored',
    removedAt,
    detail: `Rows removed ${removedAt}. The snapshot’s ID and history are kept.`,
    rule: policy
      ? `Uncited, ${policy.uncitedYears} years after archive`
      : 'Uncited after archive',
    why: 'No signed record cited this snapshot, so the retention job removed its rows. Links and citations still open this page; the data itself is gone.',
  }
}

export function describeSnapshotKeeping(
  version: SnapshotVersion | null | undefined,
): SnapshotRetentionView | null {
  if (!version) return null

  if (isSnapshotTombstone(version)) {
    const tombstone = describeSnapshotTombstone(version)

    return {
      label: tombstone.label,
      tone: tombstone.tone,
      detail: tombstone.detail,
      policy: describeRetentionPolicy(version.retention),
    }
  }

  return describeSnapshotRetention(version.retention)
}

export function describeSnapshotSource(
  source: DatasetVersionSource | null | undefined,
): string {
  if (!source) return '—'

  if (source.kind === 'pipeline_run') {
    const bits = [source.definitionName ?? 'Pipeline run']

    if (source.triggerKind) bits.push(source.triggerKind)

    if (source.status) bits.push(source.status)

    if (source.label) bits.push(source.label)

    return bits.join(' · ')
  }

  if (source.kind === 'import') {
    return source.label ? `Imported from ${source.label}` : 'Imported'
  }

  if (source.kind === 'api') return 'Saved through the API'

  return 'Saved by hand'
}

export interface SnapshotCitationCounts {
  signedRevisions: number
  pipelineRuns: number
  analyses: number
}

export function countSnapshotCitations(
  citedBy: DatasetVersionCitations | null | undefined,
): SnapshotCitationCounts {
  return {
    signedRevisions: citedBy?.signedRevisions.length ?? 0,
    pipelineRuns: citedBy?.pipelineRuns.length ?? 0,
    analyses: citedBy?.analyses.length ?? 0,
  }
}

export function hasSnapshotCitations(
  citedBy: DatasetVersionCitations | null | undefined,
): boolean {
  const counts = countSnapshotCitations(citedBy)

  return (
    counts.signedRevisions > 0 || counts.pipelineRuns > 0 || counts.analyses > 0
  )
}

export function describeSnapshotCitations(
  citedBy: DatasetVersionCitations | null | undefined,
): string[] {
  const lines: string[] = []

  for (const revision of citedBy?.signedRevisions ?? []) {
    lines.push(
      `Signed record ${revision.revisionId.slice(0, 8)} · ${formatDate(revision.signedAt)}`,
    )
  }

  for (const run of citedBy?.pipelineRuns ?? []) {
    lines.push(`Pipeline run ${run.runId.slice(0, 8)} · ${run.status}`)
  }

  for (const analysis of citedBy?.analyses ?? []) {
    lines.push(`Analysis in ${analysis.recordId.slice(0, 8)}`)
  }

  return lines
}

export interface SnapshotComparePage {
  counts: DatasetVersionChange
  offset: number
  limit: number
  rows: unknown[]
}

export function snapshotCompareTotalRows(counts: DatasetVersionChange): number {
  return counts.added + counts.removed + counts.changed
}

export function hasMoreSnapshotCompareRows(page: SnapshotComparePage): boolean {
  return page.offset + page.rows.length < snapshotCompareTotalRows(page.counts)
}

const refusalCodeSchema = z.object({ code: z.string() })

export function describeSnapshotError(cause: unknown): string {
  const refusal = refusalCodeSchema.safeParse(cause)

  if (refusal.success) {
    const { code } = refusal.data

    if (code === 'SB001')
      return 'This dataset changed elsewhere. Refresh and try again.'

    if (code === '42501')
      return 'You do not have permission to snapshot this dataset.'

    if (code === '22023') return 'Archived datasets cannot be snapshotted.'
  }

  if (cause instanceof Error && cause.message) return cause.message

  return 'Please try again.'
}

export function describeKeepError(cause: unknown): string {
  const refusal = refusalCodeSchema.safeParse(cause)

  if (refusal.success) {
    const { code } = refusal.data

    if (code === '42501')
      return 'You do not have permission to keep this snapshot, or it is not in the active workspace.'

    if (code === '22023')
      return 'Enter a reason between 1 and 500 characters to keep this snapshot.'
  }

  if (cause instanceof Error && cause.message) return cause.message

  return 'Please try again.'
}
