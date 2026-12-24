import { DataClientError } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  describePlannerError,
  editStudyTask,
  moveStudyTaskDue,
  setStudyTaskClientVisible,
  toStudyTask,
} from '#/lib/planner'
import type { StudyTask, StudyTaskStatus, StudyTaskWire } from '#/lib/planner'
import { defineInstantEntity, useInstantSave } from '#/lib/instant'
import { t } from '#/copy'
import { studyKeys } from './study-data'
import { useQueryClient } from '@tanstack/react-query'

// Milestones (study tasks) on the shared save path: the project's Milestones
// page, a study's Milestones tab and the milestone panel all draw the same
// row, so a change shows on every one of them at once.
export const studyTaskEntity = defineInstantEntity<StudyTask>({
  name: 'study-task',
  getKey: (row) => row.id,
  version: (row) => row.metadataVersion,
  // Someone else's change to a milestone: the project's list, a study's tab,
  // risks and due-date history.
  live: {
    entityTypes: ['study_task', 'study_task_due_change'],
    keys: () => [['ui-port', 'milestones'], studyKeys.all],
  },
})

// The row as the server now has it. The write answers with the task alone, so
// what the list joins on (people, resources, conditions, linked records)
// stays as it was.
function confirmedRow(wire: StudyTaskWire, before: StudyTask): StudyTask {
  return {
    ...toStudyTask(wire),
    assignments: before.assignments,
    resources: before.resources,
    deliverables: before.deliverables,
    linkedExperimentIdentifier: before.linkedExperimentIdentifier,
    linkedExperimentTitle: before.linkedExperimentTitle,
    linkedProtocolIdentifier: before.linkedProtocolIdentifier,
  }
}

export function describeStudyTaskError(error: Error): string {
  return error instanceof DataClientError &&
    (error.code === 'stale_version' || error.code === 'SB001')
    ? t('studies.panel.stale')
    : describePlannerError(error)
}

// What each save sends; the guesses mirror what the server writes.
export interface StudyTaskChange {
  taskId: string
}

export type StudyTaskStatusChange = StudyTaskChange & {
  status: StudyTaskStatus
}

export type StudyTaskDueChange = StudyTaskChange & {
  dueAt: string
  reason: string
  notifyClient: boolean
}

export type StudyTaskVisibleChange = StudyTaskChange & {
  clientVisible: boolean
  reason: string
}

export type StudyTaskRename = StudyTaskChange & { title: string }

export type StudyTaskSaveKind = 'status' | 'rename' | 'moveDue' | 'visible'

// The instant saves a milestone screen can make. `onFailed` is for a screen
// that wants to put typing back; the reason is shown either way.
export function useStudyTaskSaves(handlers?: {
  onFailed?: (error: Error, what: StudyTaskSaveKind) => void
  onSaved?: (what: StudyTaskSaveKind, input: StudyTaskChange) => void
}) {
  const queryClient = useQueryClient()

  const shared = <Input extends StudyTaskChange>(what: StudyTaskSaveKind) => ({
    key: (input: Input) => input.taskId,
    describeError: describeStudyTaskError,
    // Risks, due-date history and the like follow the change; the row doesn't wait.
    invalidates: () => [['ui-port', 'milestones']],
    refetch: () =>
      queryClient.invalidateQueries({ queryKey: ['ui-port', 'milestones'] }),
    onFailed: (error: Error) => handlers?.onFailed?.(error, what),
  })

  const setStatus = useInstantSave(studyTaskEntity, {
    ...shared<StudyTaskStatusChange>('status'),
    onSaved: (_row: StudyTask, input: StudyTaskStatusChange) =>
      handlers?.onSaved?.('status', input),
    apply: (draft, input: StudyTaskStatusChange) => {
      draft.status = input.status
    },
    save: async (input, confirmed) =>
      confirmedRow(
        await editStudyTask(notebookDataClient, {
          taskId: input.taskId,
          status: input.status,
          expectedMetadataVersion: confirmed.metadataVersion,
        }),
        confirmed,
      ),
    row: (row: StudyTask) => row,
  })

  const rename = useInstantSave(studyTaskEntity, {
    ...shared<StudyTaskRename>('rename'),
    onSaved: (_row: StudyTask, input: StudyTaskRename) =>
      handlers?.onSaved?.('rename', input),
    apply: (draft, input: StudyTaskRename) => {
      draft.title = input.title
    },
    save: async (input, confirmed) =>
      confirmedRow(
        await editStudyTask(notebookDataClient, {
          taskId: input.taskId,
          title: input.title,
          expectedMetadataVersion: confirmed.metadataVersion,
        }),
        confirmed,
      ),
    row: (row: StudyTask) => row,
  })

  const moveDue = useInstantSave(studyTaskEntity, {
    ...shared<StudyTaskDueChange>('moveDue'),
    onSaved: (_row: StudyTask, input: StudyTaskDueChange) =>
      handlers?.onSaved?.('moveDue', input),
    apply: (draft, input: StudyTaskDueChange) => {
      draft.dueAt = input.dueAt
    },
    save: async (input, confirmed) =>
      confirmedRow(
        await moveStudyTaskDue(notebookDataClient, {
          taskId: input.taskId,
          dueAt: input.dueAt,
          reason: input.reason,
          notifyClient: input.notifyClient,
          expectedMetadataVersion: confirmed.metadataVersion,
        }),
        confirmed,
      ),
    row: (row: StudyTask) => row,
  })

  const setVisible = useInstantSave(studyTaskEntity, {
    ...shared<StudyTaskVisibleChange>('visible'),
    onSaved: (_row: StudyTask, input: StudyTaskVisibleChange) =>
      handlers?.onSaved?.('visible', input),
    apply: (draft, input: StudyTaskVisibleChange) => {
      draft.clientVisible = input.clientVisible
      draft.sharedSince = input.clientVisible
        ? new Date().toISOString()
        : draft.sharedSince
    },
    save: async (input, confirmed) =>
      confirmedRow(
        await setStudyTaskClientVisible(notebookDataClient, {
          taskId: input.taskId,
          clientVisible: input.clientVisible,
          reason: input.reason,
          expectedMetadataVersion: confirmed.metadataVersion,
        }),
        confirmed,
      ),
    row: (row: StudyTask) => row,
  })

  return { setStatus, rename, moveDue, setVisible }
}
