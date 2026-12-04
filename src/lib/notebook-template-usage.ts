import type { NotebookTemplateVersion } from './notebook-template-data'

export type TemplateUseStatus = 'signed' | 'in-review' | 'in-progress'

export interface TemplateUsageRecord {
  id: string
  identifier: string
  title: string
  status: string
  locked_at: string | null
  project_id: string | null
  created_by_user_id: string | null
  created_at: string
  updated_at: string
  source_notebook_template_version_id: string | null
}

export function templateUseStatus(record: {
  status: string
  locked_at: string | null
}): TemplateUseStatus {
  if (record.locked_at) return 'signed'

  if (record.status.toLowerCase().includes('review')) return 'in-review'

  return 'in-progress'
}

export interface TemplateUseCounts {
  total: number
  inProgress: number
  inReview: number
  signed: number
}

export function countTemplateUse<
  T extends { status: string; locked_at: string | null },
>(records: T[]): TemplateUseCounts {
  const counts: TemplateUseCounts = {
    total: 0,
    inProgress: 0,
    inReview: 0,
    signed: 0,
  }

  for (const record of records) {
    counts.total += 1

    switch (templateUseStatus(record)) {
      case 'signed':
        counts.signed += 1
        break
      case 'in-review':
        counts.inReview += 1
        break
      case 'in-progress':
        counts.inProgress += 1
        break
    }
  }

  return counts
}

export interface TemplateInUseMatrixRow extends TemplateUseCounts {
  version: NotebookTemplateVersion
}

export function buildInUseMatrix(
  records: TemplateUsageRecord[],
  versions: NotebookTemplateVersion[],
): TemplateInUseMatrixRow[] {
  const byVersion = new Map<string, TemplateUsageRecord[]>()

  for (const record of records) {
    const key = record.source_notebook_template_version_id

    if (!key) continue
    const bucket = byVersion.get(key) ?? []
    bucket.push(record)
    byVersion.set(key, bucket)
  }

  return [...versions]
    .sort((a, b) => b.version - a.version)
    .map((version) => ({
      version,
      ...countTemplateUse(byVersion.get(version.id) ?? []),
    }))
}

export interface InUseStaleness {
  behind: number

  updatable: number

  stays: number
}

export function inUseStaleness(
  records: TemplateUsageRecord[],
  currentVersionId: string | undefined,
): InUseStaleness {
  let behind = 0
  let updatable = 0
  let stays = 0

  for (const record of records) {
    if (!currentVersionId) break

    if (record.source_notebook_template_version_id === currentVersionId)
      continue
    behind += 1

    if (record.locked_at) {
      stays += 1
      continue
    }

    if (!record.status.toLowerCase().includes('review')) updatable += 1
  }

  return { behind, updatable, stays }
}

export interface InUseFilters {
  versionId?: string
  projectId?: string
}

export function filterInUseRecords<T extends TemplateUsageRecord>(
  records: T[],
  filters: InUseFilters,
): T[] {
  return records.filter((record) => {
    if (
      filters.versionId &&
      record.source_notebook_template_version_id !== filters.versionId
    )
      return false

    if (filters.projectId && record.project_id !== filters.projectId)
      return false

    return true
  })
}
