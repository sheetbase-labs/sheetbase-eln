import { useQuery } from '@tanstack/react-query'

import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { DataClientError } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import { toStudyTask } from '#/lib/planner'
import type { StudyTask, StudyTaskWire } from '#/lib/planner'

const client = notebookDataClient

export const studyKeys = {
  all: ['studies'] as const,
  list: ['studies', 'list'] as const,
  one: (id: string) => ['studies', 'one', id] as const,
  projects: (id: string) => ['studies', 'projects', id] as const,
  experiments: (id: string) => ['studies', 'experiments', id] as const,
  snapshots: (id: string) => ['studies', 'snapshots', id] as const,
  milestones: (id: string) => ['studies', 'milestones', id] as const,
  milestoneRisks: ['studies', 'milestone-risks'] as const,
  milestoneLinks: ['studies', 'milestone-links'] as const,
  milestoneOwners: ['studies', 'milestone-owners'] as const,
}

interface StudyWire {
  id: string
  workspace_id: string
  identifier: string
  title: string
  status: string
  metadata_version: number
  updated_at: string
  created_by_user_id: string
  archived_at: string | null
  studies: {
    summary: string | null
    starts_on: string | null
    ends_on: string | null
    plan_version: number
  } | null
}

export interface Study {
  id: string
  workspaceId: string
  identifier: string
  title: string
  status: string
  metadataVersion: number
  updatedAt: string
  createdByUserId: string
  archivedAt: string | null
  description: string
  startsOn: string | null
  endsOn: string | null
  planVersion: number
}

const SELECT =
  'id,workspace_id,identifier,title,status,metadata_version,updated_at,created_by_user_id,archived_at,studies!studies_record_id_fkey(summary,starts_on,ends_on,plan_version)'

function toStudy(row: StudyWire): Study {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    identifier: row.identifier,
    title: row.title,
    status: row.status,
    metadataVersion: row.metadata_version,
    updatedAt: row.updated_at,
    createdByUserId: row.created_by_user_id,
    archivedAt: row.archived_at,
    description: row.studies?.summary ?? '',
    startsOn: row.studies?.starts_on ?? null,
    endsOn: row.studies?.ends_on ?? null,
    planVersion: row.studies?.plan_version ?? 1,
  }
}

export async function fetchStudies(): Promise<Study[]> {
  const rows = await client.list<StudyWire>(
    'records',
    `?kind=eq.study&deleted_at=is.null&order=updated_at.desc&limit=500&select=${SELECT}`,
  )

  return rows.map(toStudy)
}

export async function fetchStudy(id: string): Promise<Study | null> {
  const rows = await client.list<StudyWire>(
    'records',
    `?kind=eq.study&id=eq.${encodeURIComponent(id)}&select=${SELECT}`,
  )

  return rows[0] ? toStudy(rows[0]) : null
}

export function useStudy(id: string) {
  return useQuery({
    queryKey: studyKeys.one(id),
    queryFn: () => fetchStudy(id),
  })
}

export interface CreateStudyInput {
  workspaceId: string
  title: string
  description: string
  homeProjectId: string
  startsOn: string | undefined
  endsOn: string | undefined
}

export async function createStudy(input: CreateStudyInput): Promise<{
  id: string
}> {
  return client.rpc<{ id: string }>('create_study', {
    p_workspace_id: input.workspaceId,
    p_title: input.title.trim(),
    p_home_project_id: input.homeProjectId || null,
    p_summary: input.description.trim() || null,
    p_starts_on: input.startsOn ?? null,
    p_ends_on: input.endsOn ?? null,
  })
}

export interface StudyEdit {
  title?: string
  description?: string
  startsOn?: string | null
  endsOn?: string | null
}

/** edit_study rewrites every field it is given, so unchanged ones are sent as they are. */
export async function editStudy(study: Study, edit: StudyEdit): Promise<void> {
  await client.rpc('edit_study', {
    p_study_record_id: study.id,
    p_expected_metadata_version: study.metadataVersion,
    p_title: edit.title ?? study.title,
    p_status: study.status,
    p_summary: (edit.description ?? study.description).trim() || null,
    p_starts_on: edit.startsOn === undefined ? study.startsOn : edit.startsOn,
    p_ends_on: edit.endsOn === undefined ? study.endsOn : edit.endsOn,
    p_custom_fields: null,
  })
}

/** The proxy reports the database's SB001 as a 409 conflict, whichever field it fills. */
function isStaleVersion(error: DataClientError): boolean {
  return error.status === 409 || error.code === 'SB001'
}

/**
 * A description is saved from a closure over the study as last rendered, and
 * Undo is offered the moment a save lands, before the page has fetched the
 * study's new version. Undo then sent the old version and was refused
 * ("metadata version mismatch"), so the edit stayed. The description is the
 * person's own words, so on a version mismatch it is saved again over the
 * study as it is now.
 */
export async function editStudyDescription(
  study: Study,
  description: string,
  io: {
    edit: (study: Study, edit: StudyEdit) => Promise<void>
    fetch: (id: string) => Promise<Study | null>
  } = { edit: editStudy, fetch: fetchStudy },
): Promise<void> {
  try {
    await io.edit(study, { description })
  } catch (error) {
    if (!(error instanceof DataClientError) || !isStaleVersion(error))
      throw error
    const current = await io.fetch(study.id)

    if (!current) throw error
    await io.edit(current, { description })
  }
}

export interface StudyProjectLink {
  projectId: string
  title: string
  relationship: 'home' | 'participating'
}

export async function fetchStudyProjects(
  studyId: string,
): Promise<StudyProjectLink[]> {
  const rows = await client.list<{
    project_id: string
    relationship: 'home' | 'participating'
    projects: { title: string } | null
  }>(
    'study_projects',
    `?study_record_id=eq.${encodeURIComponent(studyId)}&order=created_at.asc&select=project_id,relationship,projects(title)`,
  )

  return rows.map((row) => ({
    projectId: row.project_id,
    title: row.projects?.title ?? row.project_id,
    relationship: row.relationship,
  }))
}

export interface StudyExperimentLink {
  experimentId: string
  identifier: string
  title: string
  status: string
}

export async function fetchStudyExperiments(
  studyId: string,
): Promise<StudyExperimentLink[]> {
  const rows = await client.list<{
    experiment_record_id: string
    records: { identifier: string; title: string; status: string } | null
  }>(
    'study_experiments',
    `?study_record_id=eq.${encodeURIComponent(studyId)}&order=created_at.asc&select=experiment_record_id,records!study_experiments_experiment_record_id_fkey(identifier,title,status)`,
  )

  return rows.map((row) => ({
    experimentId: row.experiment_record_id,
    identifier: row.records?.identifier ?? '',
    title: row.records?.title ?? row.experiment_record_id,
    status: row.records?.status ?? '',
  }))
}

export async function linkStudyProject(
  studyId: string,
  projectId: string,
): Promise<void> {
  await client.rpc('link_study_project', {
    p_study_record_id: studyId,
    p_project_id: projectId,
    p_relationship: 'participating',
  })
}

export async function linkStudyExperiment(
  studyId: string,
  experimentId: string,
): Promise<void> {
  await client.rpc('link_study_experiment', {
    p_study_record_id: studyId,
    p_experiment_record_id: experimentId,
    p_relationship: 'member',
  })
}

export interface StudySnapshot {
  id: string
  planVersion: number
  reason: string | null
  createdAt: string
}

export async function fetchStudySnapshots(
  studyId: string,
): Promise<StudySnapshot[]> {
  const rows = await client.list<{
    id: string
    plan_version: number
    reason: string | null
    created_at: string
  }>(
    'study_plan_snapshots',
    `?study_record_id=eq.${encodeURIComponent(studyId)}&order=plan_version.desc&select=id,plan_version,reason,created_at`,
  )

  return rows.map((row) => ({
    id: row.id,
    planVersion: row.plan_version,
    reason: row.reason,
    createdAt: row.created_at,
  }))
}

export async function snapshotStudyPlan(
  studyId: string,
  reason: string,
): Promise<void> {
  await client.rpc('snapshot_study_plan', {
    p_study_record_id: studyId,
    p_reason: reason.trim() || null,
  })
}

export function studyWindow(study: Pick<Study, 'startsOn' | 'endsOn'>): string {
  const from = study.startsOn ? formatDate(study.startsOn) : null
  const to = study.endsOn ? formatDate(study.endsOn) : null

  if (from && to) return t('studies.window.between', { from, to })

  if (from) return t('studies.window.from', { date: from })

  if (to) return t('studies.window.until', { date: to })

  return ''
}

/** A study's own milestones: planner tasks of type milestone filed under it. */
export async function fetchStudyMilestones(
  studyId: string,
): Promise<StudyTask[]> {
  const rows = await client.list<StudyTaskWire>(
    'study_tasks',
    `?study_record_id=eq.${encodeURIComponent(studyId)}&task_type=eq.milestone&order=due_at.asc,title`,
  )

  return rows.map((row) => toStudyTask(row))
}

export function useStudyMilestones(studyId: string) {
  return useQuery({
    queryKey: studyKeys.milestones(studyId),
    queryFn: () => fetchStudyMilestones(studyId),
    enabled: Boolean(studyId),
  })
}
