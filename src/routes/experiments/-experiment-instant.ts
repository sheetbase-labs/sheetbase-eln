import { defineInstantEntity } from '#/lib/instant'
import { customWorkflowStatuses } from '#/lib/workflow-words'
import { DataClientError } from '#/lib/data-client'
import { t } from '#/copy'
import { notebookQueryKeys } from '#/lib/notebook-data'
import type { QueryClient } from '@tanstack/react-query'
import type { NotebookRecord } from '#/lib/notebook-data'
import type { ExperimentRecordRow } from './-experiment-data'

// The experiment page on the shared save path: the header, the status chip and
// the menu all draw this row, so a change shows everywhere at once.
export const experimentEntity = defineInstantEntity<ExperimentRecordRow>({
  name: 'experiment',
  getKey: (row) => row.id,
  version: (row) => Number(row.metadata_version),
})

const now = () => new Date().toISOString()

// A lab can rename its statuses; the first one in a category is what the
// server picks when the person starts or resumes work.
function firstOf(category: 'active' | 'done', fallback: string): string {
  return (
    customWorkflowStatuses('experiment').find((s) => s.category === category)
      ?.key ?? fallback
  )
}

export const startedStatus = () => firstOf('active', 'in_progress')

// What each action will do, drawn before the server answers. The server's
// row replaces it as soon as it lands.
export const experimentGuess = {
  start: (draft: ExperimentRecordRow) => {
    draft.status = startedStatus()
  },
  status: (draft: ExperimentRecordRow, status: string) => {
    draft.status = status
  },
  archive: (draft: ExperimentRecordRow) => {
    draft.archived_at = now()
  },
  restore: (draft: ExperimentRecordRow) => {
    draft.archived_at = null
  },
  move: (draft: ExperimentRecordRow, projectId: string) => {
    draft.project_id = projectId
  },
  rename: (draft: ExperimentRecordRow, title: string) => {
    draft.title = title
  },
}

// The reason in the person's words: the data proxy sends categories, so a
// clash with someone else's edit arrives as `stale_version`.
export function describeExperimentError(error: Error): string {
  if (
    error instanceof DataClientError &&
    (error.code === 'stale_version' || error.code === 'SB001')
  )
    return t('projects.lifecycle.changedElsewhere')

  return error.message || t('projects.lifecycle.failed')
}

// The notebook under the header (its Submit button, its read-only state) draws
// its own copy of the record, so the guess has to reach it as well.
export function guessNotebookRecord(
  queryClient: QueryClient,
  recordId: string,
  patch: Partial<Pick<NotebookRecord, 'status' | 'archivedAt'>>,
): void {
  const key = notebookQueryKeys.record(recordId)
  void queryClient.cancelQueries({ queryKey: key })
  queryClient.setQueryData<NotebookRecord>(key, (old) =>
    old ? { ...old, ...patch } : old,
  )
}
