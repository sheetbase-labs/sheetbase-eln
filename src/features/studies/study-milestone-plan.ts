import { useMemo } from 'react'
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  fetchWorkspaceMemberIdentities,
  workspaceMemberQueryKeys,
} from '#/components/projects/project-data'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { DataClientError } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  createStudyTask,
  describePlannerError,
  editStudyTask,
  fetchMilestoneRisks,
  fetchStudyDependencies,
  fetchStudyTaskAssignments,
  moveStudyTaskDue,
} from '#/lib/planner'
import type { MilestoneRisk, StudyTask } from '#/lib/planner'

import { studyKeys, useStudyMilestones } from './study-data'
import type { Study } from './study-data'

const STALE = 'SB001'

/** What a study's Milestones tab reads, and every change it can make. */
export function useStudyMilestonePlan(
  study: Study,
  onAdded: (task: { id: string }) => void,
  onMoved: () => void,
) {
  const queryClient = useQueryClient()
  const tasks = useStudyMilestones(study.id)
  const milestones = useMemo(() => tasks.data ?? [], [tasks.data])
  const hasMilestones = milestones.length > 0

  const risks = useQuery({
    queryKey: [...studyKeys.milestoneRisks, study.workspaceId],
    queryFn: () => fetchMilestoneRisks(notebookDataClient, study.workspaceId),
    staleTime: 15_000,
    enabled: hasMilestones,
  })

  const dependencies = useQuery({
    queryKey: [...studyKeys.milestoneLinks, study.workspaceId],
    queryFn: () =>
      fetchStudyDependencies(notebookDataClient, study.workspaceId),
    enabled: hasMilestones,
  })

  const members = useQuery({
    queryKey: workspaceMemberQueryKeys.identities,
    queryFn: () => fetchWorkspaceMemberIdentities(),
  })

  const owners = useQueries({
    queries: milestones.map((task) => ({
      queryKey: [...studyKeys.milestoneOwners, task.id],
      queryFn: () => fetchStudyTaskAssignments(notebookDataClient, task.id),
      staleTime: 15_000,
    })),
  })

  // Each change waits for the milestones to be read again before it reports
  // success: the next change is sent with the version on screen, and one made
  // while the old version was still showing was refused as out of date.
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: studyKeys.all })

  const failed = (what: string) => (error: Error) => {
    if (error instanceof DataClientError && error.code === STALE) {
      toast(t('studies.panel.stale'))

      return
    }

    toast(what, { description: describePlannerError(error) })
  }

  const add = useMutation({
    mutationFn: (input: { title: string; dueAt: string }) =>
      createStudyTask(notebookDataClient, study.workspaceId, {
        title: input.title,
        taskType: 'milestone',
        studyRecordId: study.id,
        dueAt: input.dueAt,
        status: 'not_started',
      }),
    onSuccess: async (task) => {
      await refresh()
      onAdded(task)
      toast(t('projects.projectMilestones.toasts.added'))
    },
    onError: failed(t('projects.projectMilestones.errors.add')),
  })

  const setStatus = useMutation({
    mutationFn: (input: { task: StudyTask; done: boolean }) =>
      editStudyTask(notebookDataClient, {
        taskId: input.task.id,
        status: input.done ? 'completed' : 'not_started',
        expectedMetadataVersion: input.task.metadataVersion,
      }),
    onSuccess: async (_row, input) => {
      await refresh()
      toast(
        input.done
          ? t('projects.projectMilestones.toasts.markedDone')
          : t('studies.milestones.reopened'),
      )
    },
    onError: (error, input) =>
      failed(
        input.done
          ? t('projects.projectMilestones.errors.markDone')
          : t('studies.milestones.reopenError'),
      )(error),
  })

  const move = useMutation({
    mutationFn: (input: { task: StudyTask; dueAt: string; reason: string }) =>
      moveStudyTaskDue(notebookDataClient, {
        taskId: input.task.id,
        dueAt: input.dueAt,
        reason: input.reason,
        notifyClient: false,
        expectedMetadataVersion: input.task.metadataVersion,
      }),
    onSuccess: async () => {
      await refresh()
      onMoved()
      toast(t('projects.projectMilestones.toasts.dateChanged'))
    },
    onError: (error) => {
      onMoved()
      failed(t('projects.projectMilestones.errors.move'))(error)
    },
  })

  const riskByTask = useMemo(
    () =>
      new Map<string, MilestoneRisk>(
        (risks.data ?? []).map((risk) => [risk.taskId, risk]),
      ),
    [risks.data],
  )

  const ownerOf = (taskId: string) => {
    const index = milestones.findIndex((item) => item.id === taskId)

    return owners[index]?.data?.find((a) => a.role === 'assignee') ?? null
  }

  return {
    tasks,
    milestones,
    risks,
    riskByTask,
    dependencies: dependencies.data ?? [],
    members: members.data ?? [],
    ownerOf,
    refresh,
    add,
    setStatus,
    move,
  }
}

export type StudyMilestonePlan = ReturnType<typeof useStudyMilestonePlan>
