import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Muted, Section } from '#/components/ui/layout'
import { ProjectMembers } from './-members-panel'
import { Field, Input } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import { useAutoSave } from '#/components/settings/use-autosave'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { personOption } from '#/components/record-picker/entity-options'
import { Select } from '#/components/ui/select'
import { useCanManageProject } from '#/lib/project-permissions'
import { useProjectChoices, withCurrent } from '#/lib/project-choices'
import {
  projectDataClient,
  PROJECTS_KEY,
  useProjectSummary,
  updateProjectDetails,
  fetchWorkspaceMemberIdentities,
  workspaceMemberQueryKeys,
} from '#/components/projects/project-data'
import type { ProjectSummary } from '#/components/projects/project-data'
import { t } from '#/copy'

interface ClientWire {
  id: string
  code: string
  name: string
}

export const Route = createFileRoute('/projects/$projectId/settings')({
  component: ProjectSettings,
})

function ProjectSettings() {
  const { projectId } = Route.useParams()
  const { project, query } = useProjectSummary(projectId)

  if (!project) {
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-[26px] overflow-auto px-4 py-[22px] md:px-6">
        <p className="text-body text-fg-muted">
          {query.isLoading
            ? t('projects.projectSettings.loading')
            : t('projects.projectSettings.notFound')}
        </p>
      </div>
    )
  }

  return <ProjectSettingsForm key={project.id} project={project} />
}

function projectSettingsDraft(project: ProjectSummary) {
  return {
    name: project.title,
    clientId: project.clientId ?? '',
    stage: project.stage ?? '',
    agreement: project.agreementReference ?? '',
    modality: project.modality ?? '',
    lead: project.leadUserId ?? '',
    reviewer: project.defaultReviewerUserId ?? '',
    startedOn: project.startedOn ?? '',
  }
}

function sameProjectDraft(
  a: ReturnType<typeof projectSettingsDraft>,
  b: ReturnType<typeof projectSettingsDraft>,
) {
  return (
    a.name === b.name &&
    a.clientId === b.clientId &&
    a.stage === b.stage &&
    a.agreement === b.agreement &&
    a.modality === b.modality &&
    a.lead === b.lead &&
    a.reviewer === b.reviewer &&
    a.startedOn === b.startedOn
  )
}

function ProjectSettingsForm({ project }: { project: ProjectSummary }) {
  const { modalities, stages } = useProjectChoices()
  const { projectId } = Route.useParams()
  const { context } = Route.useRouteContext()

  const { canManage } = useCanManageProject(
    projectId,
    project.leadUserId,
    context.user.id,
  )

  const queryClient = useQueryClient()

  const [draft, setDraft] = useState(() => projectSettingsDraft(project))

  const {
    name,
    clientId,
    stage,
    agreement,
    modality,
    lead,
    reviewer,
    startedOn,
  } = draft

  const setField = (field: keyof typeof draft, value: string) =>
    setDraft((current) => ({ ...current, [field]: value }))

  const members = useQuery({
    queryKey: [...workspaceMemberQueryKeys.identities, context.workspace?.id],
    queryFn: fetchWorkspaceMemberIdentities,
  })

  const clientsQuery = useQuery({
    queryKey: ['clients', context.workspace?.id],
    queryFn: () =>
      projectDataClient.list<ClientWire>(
        'clients',
        '?select=id,code,name&order=code.asc',
      ),
  })

  useAutoSave({
    draft,
    saved: projectSettingsDraft(project),
    equal: sameProjectDraft,
    valid: !!name.trim() && !project.archivedAt,
    restore: setDraft,
    message: t('projects.projectSettings.saved'),
    save: async (next) => {
      // The header and list show the new name at once; a refusal puts them back.
      const summaryKey = [...PROJECTS_KEY, 'summary']
      const before = queryClient.getQueryData<ProjectSummary[]>(summaryKey)

      queryClient.setQueryData<ProjectSummary[]>(summaryKey, (rows) =>
        rows?.map((row) =>
          row.id === project.id
            ? {
                ...row,
                title: next.name,
                modality: next.modality || null,
                stage: next.stage || null,
                agreementReference: next.agreement || null,
                startedOn: next.startedOn || null,
              }
            : row,
        ),
      )

      await updateProjectDetails(project, {
        title: next.name,
        clientId: next.clientId || null,
        modality: next.modality || null,
        stage: next.stage || null,
        leadUserId: next.lead || null,
        defaultReviewerUserId: next.reviewer || null,
        agreementReference: next.agreement || null,
        startedOn: next.startedOn || null,
      }).catch((error: Error) => {
        queryClient.setQueryData(summaryKey, before)
        throw error
      })
      await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
    },
  })

  const portal = useQuery({
    queryKey: ['ui-port', 'project-client-portal', projectId],
    queryFn: () =>
      projectDataClient
        .list<{
          id: string
          client_id: string | null
          auto_share_to_client: boolean
        }>(
          'projects',
          `?id=eq.${encodeURIComponent(projectId)}&select=id,client_id,auto_share_to_client`,
        )
        .then((rows) => rows[0] ?? null),
  })

  const setPortal = useMutation({
    mutationFn: (enabled: boolean) =>
      projectDataClient.rpc('update_project_settings', {
        p_project_id: projectId,
        p_auto_share_to_client: enabled,
      }),
    onSuccess: (_data, enabled) => {
      void queryClient.invalidateQueries({
        queryKey: ['ui-port', 'project-client-portal', projectId],
      })
      toast(
        enabled
          ? t('projects.projectSettings.portal.enabled')
          : t('projects.projectSettings.portal.disabled'),
        {
          description: enabled
            ? t('projects.projectSettings.portal.enabledHint')
            : t('projects.projectSettings.portal.disabledHint'),
        },
      )
    },
  })

  if (!canManage) {
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-[26px] overflow-auto px-4 py-[22px] md:px-6">
        <Notice
          icon="lock"
          title={t('projects.projectSettings.readOnly.title')}
        >
          {t('projects.projectSettings.readOnly.body', {
            name: project.leadName ?? t('projects.projectSettings.theLead'),
          })}
        </Notice>
      </div>
    )
  }

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-[26px] overflow-auto px-4 py-[22px] md:px-6">
        <Section title={t('projects.projectSettings.details')}>
          <fieldset
            disabled={!!project.archivedAt}
            className="m-0 flex flex-col gap-3.5 border-0 p-0"
          >
            <Field
              label={t('projects.projectSettings.name')}
              required
              className="max-w-[520px]"
            >
              <Input
                value={name}
                onChange={(e) => setField('name', e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-1 gap-x-5 gap-y-3.5 md:grid-cols-[250px_250px]">
              <Field label={t('projects.projectSettings.client')}>
                <PickerSelect
                  noun="client"
                  value={clientId}
                  onChange={(id) => setField('clientId', id)}
                  clearLabel="Internal"
                  options={(clientsQuery.data ?? []).map((c) => ({
                    id: c.id,
                    identifier: c.code,
                    label: c.name,
                  }))}
                />
              </Field>
              <Field label={t('projects.projectSettings.stage')}>
                <Select
                  value={stage}
                  onChange={(e) => setField('stage', e.target.value)}
                >
                  <option value="">—</option>
                  {withCurrent(stages, stage).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('projects.projectSettings.modality')}>
                <Select
                  value={modality}
                  onChange={(e) => setField('modality', e.target.value)}
                >
                  <option value="">—</option>
                  {withCurrent(modalities, modality).map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('projects.projectSettings.lead')}>
                <PickerSelect
                  noun="member"
                  value={lead}
                  onChange={(id) => setField('lead', id)}
                  clearLabel="Not assigned"
                  options={(members.data ?? []).map((member) =>
                    personOption(member.user_id, member.name),
                  )}
                />
              </Field>
              <Field label={t('projects.projectSettings.reviewer')}>
                <PickerSelect
                  noun="member"
                  value={reviewer}
                  onChange={(id) => setField('reviewer', id)}
                  clearLabel="Not assigned"
                  options={(members.data ?? []).map((member) =>
                    personOption(member.user_id, member.name),
                  )}
                />
              </Field>
              <Field label={t('projects.projectSettings.startDate')}>
                <DateField
                  value={startedOn || undefined}
                  onChange={(day) => setField('startedOn', day ?? '')}
                  label={t('projects.projectSettings.startDate')}
                  placeholder={t('common.actions.pickDate')}
                />
              </Field>
            </div>
            <Field
              label={t('projects.projectSettings.agreement')}
              hint={t('projects.projectSettings.agreementHint')}
              className="max-w-[520px]"
            >
              <Input
                value={agreement}
                onChange={(e) => setField('agreement', e.target.value)}
              />
            </Field>
          </fieldset>
        </Section>

        <ProjectMembers projectId={projectId} />
        <ProjectPortalSettings
          project={project}
          enabled={portal.data?.auto_share_to_client}
          busy={setPortal.isPending || portal.isLoading}
          onToggle={() => setPortal.mutate(!portal.data?.auto_share_to_client)}
        />
        <ProjectArchiveSettings project={project} />
      </div>
    </>
  )
}

function ProjectPortalSettings({
  project,
  enabled,
  busy,
  onToggle,
}: {
  project: ProjectSummary
  enabled: boolean | undefined
  busy: boolean
  onToggle: () => void
}) {
  return (
    <Section title={t('projects.projectSettings.portal.title')}>
      {project.clientCode || project.clientName ? (
        <div className="flex flex-col gap-2.5">
          <Muted>
            {enabled
              ? t('projects.projectSettings.portal.on', {
                  client:
                    project.clientName ??
                    t('projects.projectSettings.portal.theClient'),
                })
              : t('projects.projectSettings.portal.off', {
                  client:
                    project.clientName ??
                    t('projects.projectSettings.portal.theClientCapital'),
                })}
          </Muted>
          <div>
            <Button
              variant={enabled ? 'secondary' : 'primary'}
              disabled={busy}
              onClick={onToggle}
            >
              {enabled
                ? t('projects.projectSettings.portal.turnOff')
                : t('projects.projectSettings.portal.turnOn')}
            </Button>
          </div>
        </div>
      ) : (
        <Muted>{t('projects.projectSettings.portal.noClient')}</Muted>
      )}
    </Section>
  )
}

function ProjectArchiveSettings({ project }: { project: ProjectSummary }) {
  const { projectId } = Route.useParams()
  const queryClient = useQueryClient()
  const router = useRouter()
  const [confirmArchive, setConfirmArchive] = useState(false)

  // Archive and restore show at once, on this page, the header and the
  // project list; the server confirms behind. A refusal puts the project back
  // as it was and says why.
  const summaryKey = [...PROJECTS_KEY, 'summary']

  const archive = useMutation({
    mutationFn: (nextArchived: boolean) =>
      projectDataClient.rpc(
        nextArchived ? 'archive_project' : 'unarchive_project',
        { p_project_id: projectId },
      ),
    onMutate: async (nextArchived) => {
      await queryClient.cancelQueries({ queryKey: summaryKey })
      const before = queryClient.getQueryData<ProjectSummary[]>(summaryKey)

      queryClient.setQueryData<ProjectSummary[]>(summaryKey, (rows) =>
        rows?.map((row) =>
          row.id === projectId
            ? {
                ...row,
                archivedAt: nextArchived ? new Date().toISOString() : null,
              }
            : row,
        ),
      )

      setConfirmArchive(false)

      return { before }
    },
    onSuccess: (_data, nextArchived) => {
      toast(
        nextArchived
          ? t('projects.projectSettings.archived')
          : t('projects.projectSettings.restored'),
      )
    },
    onError: (error, _nextArchived, context) => {
      if (context?.before) queryClient.setQueryData(summaryKey, context.before)

      toast.error(error.message)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
      void router.invalidate()
    },
  })

  return (
    <>
      <Section title={t('projects.projectSettings.archive.title')}>
        <Notice
          tone="warn"
          icon={false}
          className="max-w-[640px]"
          action={
            project.archivedAt ? (
              <Button
                variant="secondary"
                disabled={archive.isPending}
                onClick={() => archive.mutate(false)}
              >
                {t('projects.projectSettings.archive.restore')}
              </Button>
            ) : (
              <Button variant="danger" onClick={() => setConfirmArchive(true)}>
                {t('projects.projectSettings.archive.trigger')}
              </Button>
            )
          }
        >
          {t('projects.projectSettings.archive.note')}
        </Notice>
      </Section>

      <Dialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <DialogContent className="w-[min(480px,calc(100vw-32px))]">
          <DialogHeader
            title={t('projects.projectSettings.archive.confirmTitle', {
              title: project.title,
            })}
            description={t('projects.projectSettings.archive.confirmHint', {
              id: project.displayId ?? project.key,
            })}
          />
          <DialogBody>
            <p className="m-0 text-body leading-5">
              {t('projects.projectSettings.archive.confirmBody')}
            </p>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button />}>
              {t('common.actions.cancel')}
            </DialogClose>
            <Button variant="danger-fill" onClick={() => archive.mutate(true)}>
              {t('projects.projectSettings.archive.action')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
