import { useQuery } from '@tanstack/react-query'

import type { Crumb } from '#/components/ui/breadcrumb'
import type { DataClient } from '#/lib/data-client'
import {
  notebookDataClient,
  fetchProject,
  fetchRecord,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import type { NotebookRecord } from '#/lib/notebook-data'
import {
  fetchNotebookReviewContext,
  notebookReviewActivity,
} from '#/lib/notebook-experience'
import { useProjectEditable } from '#/lib/use-project-editable'
import {
  fetchSheetInstance,
  sheetInstanceDataClient,
} from '#/lib/sheet-instance-data'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import { t } from '#/copy'

export function useSheetPageModel({
  sheetId,
  projectIdParam,
  canWrite,
  clients,
}: {
  sheetId: string
  projectIdParam: string | undefined
  /** Whether the person's role in the workspace lets them change records. */
  canWrite: boolean
  clients?: { sheets: DataClient; notebook: DataClient }
}) {
  const sheets = clients?.sheets ?? sheetInstanceDataClient
  const notebook = clients?.notebook ?? notebookDataClient

  const instanceQuery = useQuery({
    queryKey: ['sheet-instance', sheetId],
    queryFn: () => fetchSheetInstance(sheetId, sheets),
  })

  const instance = instanceQuery.data ?? null
  const instanceProjectId = instance?.projectId ?? projectIdParam ?? null
  const owningRecordId = instance?.notebookRecordId ?? null

  const projectQuery = useQuery({
    queryKey: notebookQueryKeys.project(instanceProjectId ?? 'none'),
    queryFn: () => fetchProject(notebook, instanceProjectId!),
    enabled: Boolean(instanceProjectId),
  })

  const owningRecordQuery = useQuery({
    queryKey: notebookQueryKeys.record(owningRecordId ?? 'none'),
    queryFn: () => fetchRecord(notebook, owningRecordId!),
    enabled: Boolean(owningRecordId),
  })

  // An experiment waiting for a reviewer holds its sheets still too.
  const reviewQuery = useQuery({
    queryKey: notebookQueryKeys.review(owningRecordId ?? 'none'),
    queryFn: () => fetchNotebookReviewContext(notebook, owningRecordId!),
    enabled: Boolean(owningRecordId),
  })

  const projectEditable = useProjectEditable(instanceProjectId, notebook)

  return {
    instance,
    instanceQuery,
    instanceProjectId,
    trail: sheetTrail({
      instance,
      instanceProjectId,
      projectTitle: projectQuery.data?.title,
      owningRecordId,
      owningRecord: owningRecordQuery.data,
    }),
    // The server refuses the save in each of these cases, so the sheet offers
    // no editing instead of a change that comes back refused.
    readOnly:
      !canWrite ||
      !projectEditable ||
      notebookReviewActivity(reviewQuery.data) === 'submitted' ||
      owningRecordReadOnly(owningRecordId, owningRecordQuery.data),
  }
}

function sheetTrail({
  instance,
  instanceProjectId,
  projectTitle,
  owningRecordId,
  owningRecord,
}: {
  instance: SheetInstance | null
  instanceProjectId: string | null
  projectTitle: string | undefined
  owningRecordId: string | null
  owningRecord: NotebookRecord | null | undefined
}): Crumb[] {
  const trail: Crumb[] = []

  if (instanceProjectId) {
    trail.push({
      label: projectTitle ?? t('notebook.sheetPage.label'),
      link: {
        to: '/projects/$projectId',
        params: { projectId: instanceProjectId },
      },
    })
  }

  if (owningRecordId && owningRecord) {
    trail.push({
      label: owningRecord.title,
      link:
        owningRecord.kind === 'experiment'
          ? { to: '/experiments/$expId', params: { expId: owningRecordId } }
          : {
              to: '/records/$recordId/notebook',
              params: { recordId: owningRecordId },
            },
    })
  }

  trail.push({
    label: instance?.displayId ?? t('notebook.sheetPage.sheetLabel'),
    mono: true,
  })

  return trail
}

function owningRecordReadOnly(
  owningRecordId: string | null,
  owningRecord: NotebookRecord | null | undefined,
): boolean {
  if (!owningRecordId) return false

  return Boolean(
    !owningRecord || owningRecord.lockedAt || owningRecord.archivedAt,
  )
}
