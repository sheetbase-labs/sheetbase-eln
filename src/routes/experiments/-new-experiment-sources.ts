import { useQuery } from '@tanstack/react-query'

import { buildTemplateRows } from '#/components/templates/templates-data'
import { t } from '#/copy'
import {
  fetchAllNotebookTemplateVersions,
  fetchNotebookTemplates,
} from '#/lib/notebook-template-data'
import { notebookDataClient } from '#/lib/notebook-data'
import type { DataClient } from '#/lib/data-client'
import { fetchMyProjectAssignments } from '#/lib/workspace-access'

export interface ProjectOption {
  id: string
  title: string
  archived_at: string | null
  status: string
  default_reviewer_user_id?: string | null
  updated_at?: string
}

export const FORM_READ_TIMEOUT_MS = 10_000

export function withDeadline<T>(read: Promise<T>, label: string): Promise<T> {
  const deadline = new Promise<never>((_resolve, reject) => {
    setTimeout(
      () =>
        reject(
          new Error(
            t('projects.newExperiment.timeout', {
              label,
              seconds: FORM_READ_TIMEOUT_MS / 1000,
            }),
          ),
        ),
      FORM_READ_TIMEOUT_MS,
    )
  })

  return Promise.race([read, deadline])
}

interface NewExperimentSources {
  sampleId?: string
  seriesId?: string
  templateWanted: boolean
}

export function useNewExperimentSources({
  sampleId,
  seriesId,
  templateWanted,
  client = notebookDataClient,
}: NewExperimentSources & { client?: DataClient }) {
  const projects = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'projects'],
    queryFn: () =>
      withDeadline(
        client.list<ProjectOption>(
          'projects',
          '?select=id,title,archived_at,status,default_reviewer_user_id,updated_at&order=title.asc',
        ),
        t('projects.newExperiment.projectList'),
      ),

    staleTime: 0,
    retry: false,
  })

  const assignments = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'project-access'],
    queryFn: () =>
      withDeadline(
        fetchMyProjectAssignments(client),
        t('projects.newExperiment.permissionCheck'),
      ),
    staleTime: 0,
    retry: false,
  })

  const members = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'members'],
    queryFn: () =>
      client.rpc<{ user_id: string; name: string; role: string }[]>(
        'workspace_members_list',
        {},
      ),
    staleTime: 60_000,
  })

  const protocols = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'protocols'],
    queryFn: () =>
      client.list<{
        id: string
        identifier: string
        title: string
      }>(
        'records',
        '?kind=eq.protocol_template&deleted_at=is.null&order=identifier.asc&select=id,identifier,title&limit=100',
      ),
    staleTime: 60_000,
  })

  const protocolVersions = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'protocol-versions'],
    queryFn: () =>
      client.list<{
        id: string
        protocol_record_id: string
        version: number
      }>(
        'protocol_versions',
        '?status=eq.effective&order=version.desc&select=id,protocol_record_id,version&limit=100',
      ),
    staleTime: 60_000,
  })

  const templates = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'templates'],
    enabled: templateWanted,
    queryFn: async () => {
      const [list, versions] = await Promise.all([
        fetchNotebookTemplates(client, { limit: 200 }),
        fetchAllNotebookTemplateVersions(client),
      ])

      return buildTemplateRows(list, versions, []).filter(
        (row) => row.published && row.lifecycle !== 'retired',
      )
    },
    staleTime: 60_000,
  })

  const sample = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'sample', sampleId],
    queryFn: async () =>
      (
        await client.list<{
          id: string
          identifier: string
          title: string
        }>(
          'records',
          `?id=eq.${encodeURIComponent(sampleId ?? '')}&select=id,identifier,title&limit=1`,
        )
      ).at(0) ?? null,
    enabled: Boolean(sampleId),
    staleTime: 60_000,
  })

  const series = useQuery({
    queryKey: ['ui-port', 'experiments', 'new', 'series', seriesId],
    queryFn: async () =>
      (
        await client.list<{
          id: string
          identifier: string
          title: string
        }>(
          'records',
          `?id=eq.${encodeURIComponent(seriesId ?? '')}&select=id,identifier,title&limit=1`,
        )
      ).at(0) ?? null,
    enabled: Boolean(seriesId),
    staleTime: 60_000,
  })

  return {
    projects,
    assignments,
    members,
    protocols,
    protocolVersions,
    templates,
    sample,
    series,
  }
}
