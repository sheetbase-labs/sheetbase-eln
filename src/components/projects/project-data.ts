import { z } from 'zod'

import { t } from '#/copy'
import { useQuery } from '@tanstack/react-query'

import { DataClientError, createDataClient } from '#/lib/data-client'
import type { ChangeEventRecordWire } from '#/lib/notebook-data'
import type { AuditEventWire } from '#/lib/audit-history'
import { listByIds } from '#/lib/chunk-ids'

/** UI port: shared access to `project_list_summary` for the Projects area.
 * The list and the detail layout/children all read the same cached query. */

export interface ProjectSummary {
  id: string
  key: string
  title: string
  status: string
  displayId: string | null
  clientId: string | null
  clientCode: string | null
  clientName: string | null
  modality: string | null
  stage: string | null
  leadUserId: string | null
  leadName: string | null
  defaultReviewerUserId: string | null
  agreementReference: string | null
  startedOn: string | null
  /** What the project is for: plain text with light Markdown. */
  description: string | null
  revision: string
  archivedAt: string | null
  updatedAt: string
  experimentCount: number
}

interface SummaryWire {
  id: string
  key: string
  title: string
  status: string
  display_id: string | null
  client_id: string | null
  client_code: string | null
  client_name: string | null
  modality: string | null
  stage: string | null
  lead_user_id: string | null
  lead_name: string | null
  default_reviewer_user_id: string | null
  agreement_reference: string | null
  started_on: string | null
  description?: string | null
  revision: string
  archived_at: string | null
  updated_at: string
  experiment_count?: number
}

export const projectDataClient = createDataClient()
export const PROJECTS_KEY = ['projects'] as const

/**
 * A read the data layer never answers must not read as "still loading"
 * forever: the caller needs a real failure it can state and retry. The proxy
 * has no cancel, so the fetch itself runs on; what this bounds is how long the
 * UI waits before it says so.
 */
export const PROJECT_READ_DEADLINE_MS = 15_000

export function withReadDeadline<T>(
  read: Promise<T>,
  what: string,
  deadlineMs = PROJECT_READ_DEADLINE_MS,
): Promise<T> {
  // Executor form: tsconfig lib predates Promise.withResolvers (ES2024).
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new DataClientError(
          'read_timeout',
          t('projects.projectData.readTimeout', {
            what,
            seconds: Math.round(deadlineMs / 1000),
          }),
          504,
        ),
      )
    }, deadlineMs)

    read.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

export function toProjectSummary(row: SummaryWire): ProjectSummary {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    status: row.status,
    displayId: row.display_id,
    clientId: row.client_id,
    clientCode: row.client_code,
    clientName: row.client_name,
    modality: row.modality,
    stage: row.stage,
    leadUserId: row.lead_user_id,
    leadName: row.lead_name,
    defaultReviewerUserId: row.default_reviewer_user_id,
    agreementReference: row.agreement_reference,
    startedOn: row.started_on,
    description: row.description ?? null,
    revision: row.revision,
    archivedAt: row.archived_at,
    updatedAt: row.updated_at,
    experimentCount: Number(row.experiment_count ?? 0),
  }
}

export async function fetchProjectSummaries(
  workspaceId: string | undefined,
): Promise<ProjectSummary[]> {
  const rows: SummaryWire[] = []

  for (;;) {
    const page = await projectDataClient.list<SummaryWire>(
      'rpc/project_list_summary',
      `?order=updated_at.desc,id.asc&limit=200&offset=${rows.length}`,
    )

    rows.push(...page)

    if (page.length < 200) break
  }

  void workspaceId

  return rows.map(toProjectSummary)
}

export function useProjectSummary(projectId: string) {
  const query = useQuery({
    queryKey: [...PROJECTS_KEY, 'summary'],
    queryFn: () => fetchProjectSummaries(undefined),
  })

  const project = query.data?.find((p) => p.id === projectId) ?? null

  return { project, query }
}

export interface ProjectMember {
  user_id: string
  name: string
  access_level: string
  workspace_role: string | null
  project_role: string | null
  is_lead: boolean
  added_at: string
}

export interface WorkspaceMemberIdentity {
  user_id: string
  name: string
  role: string
  /** Set for a client's guest, who sees shared work but is not lab staff. */
  client_id?: string | null
}

export async function fetchProjectMembers(
  projectId: string,
): Promise<ProjectMember[]> {
  return projectDataClient.rpc<ProjectMember[]>('project_members', {
    p_project_id: projectId,
  })
}

export interface ProjectActivityEvent extends AuditEventWire {
  currentActorName: string | null
  /** Who a project access grant went to, when it went to one person. */
  currentAccessName: string | null
  currentRecord: { id: string; identifier: string; title: string } | null
}

const accessGrantSchema = z.object({
  after: z.object({ user_id: z.string() }),
})

/** The person an access grant event gave access to, if it names one. */
function accessUserId(
  payload: ChangeEventRecordWire['payload'],
): string | null {
  const grant = accessGrantSchema.safeParse(payload)

  return grant.success ? grant.data.after.user_id : null
}

export async function fetchProjectActivity(
  projectId: string,
): Promise<ProjectActivityEvent[]> {
  const events = await projectDataClient.list<
    ChangeEventRecordWire & { sequence: string }
  >(
    'change_events',
    `?project_id=eq.${encodeURIComponent(projectId)}&order=sequence.desc&limit=3&select=id,sequence,entity_type,entity_uuid,operation,record_id,actor_user_id,payload,created_at`,
  )

  const recordIds = events
    .filter((event) => event.entity_type === 'record')
    .map((event) => event.entity_uuid)

  const [actors, records] = await Promise.all([
    events.some(
      (event) => event.actor_user_id || event.entity_type === 'project_access',
    )
      ? fetchWorkspaceMemberIdentities()
      : Promise.resolve([]),
    recordIds.length
      ? listByIds(recordIds, (ids) =>
          projectDataClient.list<{
            id: string
            identifier: string
            title: string
          }>(
            'records',
            `?project_id=eq.${encodeURIComponent(projectId)}&id=in.(${ids})&select=id,identifier,title`,
          ),
        )
      : Promise.resolve([]),
  ])

  return events.map((event) => ({
    id: event.id,
    sequence: Number(event.sequence),
    entityType: event.entity_type,
    entityUuid: event.entity_uuid,
    operation: event.operation,
    recordId: event.record_id,
    projectId,
    actorUserId: event.actor_user_id,
    actorName: null,
    actorCredentialId: null,
    clientId: null,
    payload: event.payload,
    createdAt: event.created_at,
    currentActorName:
      actors.find((actor) => actor.user_id === event.actor_user_id)?.name ??
      null,
    currentAccessName:
      event.entity_type === 'project_access'
        ? (actors.find((actor) => actor.user_id === accessUserId(event.payload))
            ?.name ?? null)
        : null,
    currentRecord:
      records.find((record) => record.id === event.entity_uuid) ?? null,
  }))
}

export async function fetchWorkspaceMemberIdentities(): Promise<
  WorkspaceMemberIdentity[]
> {
  return projectDataClient.rpc<WorkspaceMemberIdentity[]>(
    'workspace_members_list',
    {},
  )
}

export const workspaceMemberQueryKeys = {
  identities: ['ui-port', 'workspace-members'] as const,
}

export interface ProjectDetailsInput {
  title: string
  clientId: string | null
  modality: string | null
  stage: string | null
  leadUserId: string | null
  defaultReviewerUserId: string | null
  agreementReference: string | null
  startedOn: string | null
}

function projectDetailsArgs(input: ProjectDetailsInput) {
  return {
    p_title: input.title.trim(),
    p_client_id: input.clientId,
    p_modality: input.modality,
    p_stage: input.stage,
    p_lead_user_id: input.leadUserId,
    p_default_reviewer_user_id: input.defaultReviewerUserId,
    p_agreement_reference: input.agreementReference,
    p_started_on: input.startedOn,
  }
}

export function createProject(input: ProjectDetailsInput) {
  return projectDataClient.rpc<{ id: string; revision: string }>(
    'create_project',
    projectDetailsArgs(input),
  )
}

/**
 * Writes only the project's description. It does not move the project's
 * `revision`, so saving it never makes an open Settings form stale.
 */
export function setProjectDescription(projectId: string, description: string) {
  return projectDataClient.rpc('set_project_description', {
    p_project_id: projectId,
    p_description: description,
  })
}

/** The canonical RPC replaces all properties, so always send a full snapshot. */
export function updateProjectDetails(
  project: Pick<ProjectSummary, 'id' | 'revision'>,
  input: ProjectDetailsInput,
) {
  return projectDataClient.rpc('update_project_details', {
    p_project_id: project.id,
    p_expected_revision: project.revision,
    ...projectDetailsArgs(input),
  })
}

/** Workspace member display names, keyed by user id. Shared by screens that
 * name the person behind a record (schedule bookers, model/template owners). */
export function useWorkspaceMemberNames() {
  return useQuery({
    // The cache entry holds the raw identities every reader of this key
    // expects; each hook shapes its own view with `select`.
    queryKey: workspaceMemberQueryKeys.identities,
    queryFn: fetchWorkspaceMemberIdentities,
    select: (members) => new Map(members.map((m) => [m.user_id, m.name])),
    staleTime: 60_000,
  })
}

export async function setProjectMember(
  projectId: string,
  userId: string,
  accessLevel: string,
): Promise<void> {
  await projectDataClient.rpc('set_project_member', {
    p_project_id: projectId,
    p_user_id: userId,
    p_access_level: accessLevel,
  })
}

export async function removeProjectMember(
  projectId: string,
  userId: string,
): Promise<void> {
  await projectDataClient.rpc('remove_project_member', {
    p_project_id: projectId,
    p_user_id: userId,
  })
}

export interface ProjectFolder {
  id: string
  project_id: string
  parent_id: string | null
  identifier: string
  name: string
}

export async function fetchProjectFolders(
  projectId: string,
): Promise<ProjectFolder[]> {
  return projectDataClient.list<ProjectFolder>(
    'folders',
    `?project_id=eq.${projectId}&archived_at=is.null&order=name.asc&select=id,project_id,parent_id,identifier,name`,
  )
}

export async function createProjectFolder(
  projectId: string,
  name: string,
  parentId: string | null,
): Promise<ProjectFolder> {
  return projectDataClient.rpc<ProjectFolder>('create_project_folder', {
    p_project_id: projectId,
    p_name: name,
    p_parent_id: parentId,
  })
}

export async function renameProjectFolder(
  folderId: string,
  name: string,
): Promise<ProjectFolder> {
  return projectDataClient.rpc<ProjectFolder>('rename_project_folder', {
    p_folder_id: folderId,
    p_name: name,
  })
}

export async function deleteProjectFolder(folderId: string): Promise<void> {
  await projectDataClient.rpc<void>('delete_project_folder', {
    p_folder_id: folderId,
  })
}

export async function moveRecordsToFolder(
  projectId: string,
  recordIds: string[],
  folderId: string | null,
): Promise<number> {
  return projectDataClient.rpc<number>('move_records_to_folder', {
    p_project_id: projectId,
    p_record_ids: recordIds,
    p_folder_id: folderId,
  })
}

// ---------------------------------------------------------------------------
// PROJ-02 — project milestones, reconciled with the study model
// (study_deliverables reached through the project's study tasks).
// ---------------------------------------------------------------------------

export interface ProjectMilestone {
  id: string
  /** A milestone task, or one of its "done when" conditions. */
  kind: 'milestone' | 'condition'
  name: string
  status: string
  dueAt: string | null
  timezone: string
  linkedRecordId: string | null
  linkedRecordIdentifier: string | null
}

interface MilestoneWire {
  id: string
  task_id: string
  name: string
  status: string
  due_at: string | null
  linked_record_id: string | null
  linked_record_identifier: string | null
}

/** The record a milestone's own condition cites: the evidence that it was reached. */
interface MilestoneEvidence {
  linkedRecordId: string | null
  linkedRecordIdentifier: string | null
}

function evidenceOf(
  rows: readonly MilestoneWire[],
  taskId: string,
): MilestoneEvidence {
  const cited = rows.find((r) => r.task_id === taskId && r.linked_record_id)

  return {
    linkedRecordId: cited?.linked_record_id ?? null,
    linkedRecordIdentifier: cited?.linked_record_identifier ?? null,
  }
}

export function useProjectMilestones(projectId: string) {
  return useQuery({
    queryKey: ['ui-port', 'project-milestones', projectId],
    enabled: projectId.length > 0,
    staleTime: 30_000,
    queryFn: async (): Promise<ProjectMilestone[]> => {
      const tasks = await projectDataClient.list<{
        id: string
        task_type: string
        title: string
        status: string
        due_at: string | null
        timezone: string
      }>(
        'study_tasks',
        `?project_id=eq.${encodeURIComponent(projectId)}&select=id,task_type,title,status,due_at,timezone&order=due_at.asc.nullslast,id.asc`,
      )

      if (tasks.length === 0) return []
      const ids = tasks.map((task) => task.id)
      const rows: MilestoneWire[] = []

      for (let i = 0; i < ids.length; i += 12) {
        const chunk = ids
          .slice(i, i + 12)
          .map((id) => encodeURIComponent(id))
          .join(',')

        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The chunks go one at a time on purpose: a large project would otherwise ask the same proxy for every twelve tasks at once.
        const part = await projectDataClient.list<MilestoneWire>(
          'study_deliverables',
          `?task_id=in.(${chunk})&select=id,task_id,name,status,due_at,linked_record_id,linked_record_identifier&order=due_at.asc.nullslast,id.asc`,
        )

        rows.push(...part)
      }

      return [
        ...tasks
          .filter((task) => task.task_type === 'milestone')
          .map((task) => ({
            id: task.id,
            kind: 'milestone' as const,
            name: task.title,
            status:
              task.status === 'completed'
                ? 'delivered'
                : task.status === 'not_started'
                  ? 'planned'
                  : task.status,
            dueAt: task.due_at,
            timezone: task.timezone,
            // A milestone is evidenced by the record one of its conditions cites.
            ...evidenceOf(rows, task.id),
          })),
        ...tasks.flatMap((task) =>
          rows.flatMap((row) =>
            row.task_id === task.id
              ? [
                  {
                    id: row.id,
                    kind: 'condition' as const,
                    name: row.name,
                    status: row.status,
                    dueAt: row.due_at,
                    timezone: task.timezone,
                    linkedRecordId: row.linked_record_id,
                    linkedRecordIdentifier: row.linked_record_identifier,
                  },
                ]
              : [],
          ),
        ),
      ].sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'))
    },
  })
}
