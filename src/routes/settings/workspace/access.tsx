import { SettingsAdd } from '#/components/shell/page-create'
import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { t } from '#/copy'
import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { Field } from '#/components/ui/input'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import {
  personOption,
  projectOption,
} from '#/components/record-picker/entity-options'
import { Select } from '#/components/ui/select'
import { DescriptionList, Muted, Section } from '#/components/ui/layout'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { usePhone } from '#/lib/use-phone'
import { toast } from '#/components/ui/sonner'
import {
  SettingsBody,
  SettingsHeader,
  CheckRow,
} from '#/components/settings/settings-page'
import { DataAccessRoles } from '#/components/settings/data-access-roles'
import { createDataClient } from '#/lib/data-client'
import { useUserNames } from '#/lib/user-names'
import { formatDate } from '#/lib/workspace-admin'
import {
  fetchWorkspaceMemberIdentities,
  fetchProjectSummaries,
} from '#/components/projects/project-data'
import {
  decideProjectAccessRequest,
  fetchProjectAccessDefaults,
  fetchProjectAccessRequests,
  fetchMyProjectPermissions,
  fetchWorkspaceAccessRules,
  fetchWorkspaceGroups,
  removeProjectAccessRule,
  setProjectAccessDefaults,
  setProjectAccessRule,
  workspaceAccessKeys,
} from '#/lib/workspace-access'
import type {
  ProjectAccessRule,
  ProjectPermissions,
  WorkspaceGroup,
} from '#/lib/workspace-access'
import { canManageSettings } from '#/lib/settings-access'

export const Route = createFileRoute('/settings/workspace/access')({
  component: Access,
})

const dataClient = createDataClient()

const columns = [
  { key: 'can_edit', label: t('common.actions.edit') },
  { key: 'can_review', label: t('settings.access.review') },
  { key: 'can_view', label: t('common.actions.view') },
  { key: 'client_portal', label: t('settings.access.clientPortal') },
] as const

type AccessKey = (typeof columns)[number]['key']

function useProjectAccessRules() {
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''
  const queryClient = useQueryClient()

  const [dialog, setDialog] = useState<
    { kind: 'add' } | { kind: 'edit'; rule: ProjectAccessRule } | null
  >(null)

  const [projectFilter, setProjectFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')

  const rules = useQuery({
    queryKey: workspaceAccessKeys.rules(workspaceId),
    queryFn: () => fetchWorkspaceAccessRules(dataClient),
    enabled: Boolean(workspaceId),
  })

  const groups = useQuery({
    queryKey: workspaceAccessKeys.groups(workspaceId),
    queryFn: () => fetchWorkspaceGroups(dataClient),
    enabled: Boolean(workspaceId),
  })

  const projects = useQuery({
    queryKey: ['settings-access-projects', workspaceId],
    queryFn: () => fetchProjectSummaries(workspaceId),
    enabled: Boolean(workspaceId),
  })

  const people = useQuery({
    queryKey: ['settings-access-people', workspaceId],
    queryFn: () => fetchWorkspaceMemberIdentities(),
    enabled: Boolean(workspaceId),
  })

  const permissions = useQuery({
    queryKey: ['settings-access-permissions', workspaceId],
    queryFn: () => fetchMyProjectPermissions(dataClient),
    enabled: Boolean(workspaceId),
  })

  const requests = useQuery({
    queryKey: workspaceAccessKeys.requests(workspaceId),
    queryFn: () => fetchProjectAccessRequests(dataClient),
    enabled: Boolean(workspaceId),
  })

  const manageableProjects = (projects.data ?? []).filter(
    (p) => permissions.data?.get(p.id)?.can_manage,
  )

  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: workspaceAccessKeys.all(workspaceId),
    })
    void queryClient.invalidateQueries({
      queryKey: ['settings-access-permissions', workspaceId],
    })
    void queryClient.invalidateQueries({ queryKey: ['ui-port', 'projects'] })
  }

  const save = useMutation({
    mutationFn: (input: Parameters<typeof setProjectAccessRule>[1]) =>
      setProjectAccessRule(dataClient, input),
    onSuccess: () => {
      invalidate()
      setDialog(null)
      toast(t('settings.access.accessRuleSavedToast'))
    },
    onError: (error: Error) =>
      toast.error(t('settings.access.couldSaveAccessToast'), {
        description: error.message,
      }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => removeProjectAccessRule(dataClient, id),
    onSuccess: () => {
      invalidate()
      setDialog(null)
      toast(t('settings.access.accessRuleRemovedToast'))
    },
    onError: (error: Error) =>
      toast.error(t('settings.access.couldRemoveAccessToast'), {
        description: error.message,
      }),
  })

  const decide = useMutation({
    mutationFn: (input: { requestId: string; approve: boolean }) =>
      decideProjectAccessRequest(dataClient, input),
    onSuccess: () => {
      invalidate()
      toast(t('settings.access.accessRequestDecidedToast'))
    },
    onError: (error: Error) =>
      toast.error(t('settings.access.couldDecideAccessToast'), {
        description: error.message,
      }),
  })

  const requestRows = requests.data ?? []

  const { userLabel } = useUserNames(
    requestRows.flatMap((r) => [r.user_id, r.decided_by_user_id ?? '']),
    context.user,
  )

  const visibleProjects = (projects.data ?? []).filter(
    (p) => !projectFilter || p.id === projectFilter,
  )

  const requestColumns: RegistryColumn<(typeof requestRows)[number]>[] = [
    {
      id: 'person',
      header: 'Person',
      cell: ({ row }) => userLabel(row.original.user_id),
    },
    {
      id: 'project',
      header: 'Project',
      cell: ({ row }) =>
        projects.data?.find((p) => p.id === row.original.project_id)?.title ??
        '—',
    },
    {
      id: 'reason',
      header: 'Reason',
      cell: ({ row }) => row.original.reason,
    },
    {
      id: 'decision',
      header: 'Decision',
      cell: ({ row }) => (
        <AccessRequestDecision
          request={row.original}
          canManage={
            permissions.data?.get(row.original.project_id)?.can_manage === true
          }
          busy={decide.isPending}
          onDecide={(approve) =>
            decide.mutate({ requestId: row.original.id, approve })
          }
          userLabel={userLabel}
        />
      ),
    },
  ]

  return {
    context,
    workspaceId,
    dialog,
    setDialog,
    projectFilter,
    setProjectFilter,
    groupFilter,
    setGroupFilter,
    rules,
    groups,
    projects,
    people,
    permissions,
    requests,
    manageableProjects,
    visibleProjects,
    requestRows,
    requestColumns,
    save,
    remove,
  }
}

function Access() {
  const access = useProjectAccessRules()

  const {
    context,
    workspaceId,
    setDialog,
    projectFilter,
    setProjectFilter,
    groupFilter,
    setGroupFilter,
    groups,
    projects,
    permissions,
    requests,
    manageableProjects,
    requestRows,
    requestColumns,
  } = access

  return (
    <>
      <SettingsHeader
        title={t('settings.access.projectAccess')}
        border={false}
        actions={
          manageableProjects.length ? (
            <SettingsAdd
              label={t('settings.access.addRule')}
              onAdd={() => setDialog({ kind: 'add' })}
            />
          ) : projects.isPending || permissions.isPending ? null : (
            <Muted>{t('settings.access.onlyProjectManager')}</Muted>
          )
        }
      >
        {t('settings.access.whoOpenEach')}
      </SettingsHeader>
      <div className="flex gap-3 border-y border-border-subtle px-4 py-2 md:px-6">
        <Field
          label={t('settings.access.project')}
          className="flex-row items-center"
        >
          <SearchableSelect
            noun="project"
            aria-label={t('settings.access.filterProjectAria')}
            className="inline-block text-label"
            value={projectFilter}
            onValueChange={(value) => setProjectFilter(value)}
          >
            <option value="">any</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </SearchableSelect>
        </Field>
        <Field
          label={t('settings.access.group')}
          className="flex-row items-center"
        >
          <SearchableSelect
            noun="group"
            aria-label={t('settings.access.filterGroupAria')}
            className="inline-block text-label"
            value={groupFilter}
            onValueChange={(value) => setGroupFilter(value)}
          >
            <option value="">any</option>
            {(groups.data ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </SearchableSelect>
        </Field>
      </div>
      <AccessProjects
        rules={access.rules}
        projects={projects}
        visibleProjects={access.visibleProjects}
        permissions={permissions}
        groupFilter={groupFilter}
        onEdit={(rule) => setDialog({ kind: 'edit', rule })}
      />
      <SettingsBody className="border-t border-border-subtle">
        <Section title={t('settings.access.defaultsNewProjects')}>
          <QaDefault
            workspaceId={workspaceId}
            groups={groups.data ?? []}
            canManage={canManageSettings(context.workspace, 'access')}
          />
        </Section>
        {requestRows.length ? (
          <Section
            title={t('settings.access.accessRequests')}
            count={requestRows.length}
          >
            <RegistryGrid
              label={t('settings.access.accessRequests')}
              rows={requestRows}
              columns={requestColumns}
              getRowId={(request) => request.id}
              selectable={false}
            />
          </Section>
        ) : null}
        {context.workspace?.role === 'owner' ||
        context.workspace?.role === 'admin' ? (
          <DataAccessRoles workspaceId={workspaceId} canManage />
        ) : null}
        {requests.isError ? (
          <ListLoadError
            list={t('common.lists.accessRequests')}
            error={requests.error}
            onRetry={() => void requests.refetch()}
            retrying={requests.isFetching}
            inline
          />
        ) : null}
      </SettingsBody>
      <AccessRuleEditor {...access} />
    </>
  )
}

function AccessRuleEditor({
  dialog,
  setDialog,
  manageableProjects,
  groups,
  people,
  save,
  remove,
}: Pick<
  ReturnType<typeof useProjectAccessRules>,
  | 'dialog'
  | 'setDialog'
  | 'manageableProjects'
  | 'groups'
  | 'people'
  | 'save'
  | 'remove'
>) {
  if (!dialog) return null

  return (
    <RuleDialog
      projects={manageableProjects}
      groups={groups.data ?? []}
      people={people.data ?? []}
      rule={dialog.kind === 'edit' ? dialog.rule : undefined}
      busy={save.isPending || remove.isPending}
      onClose={() => setDialog(null)}
      onSave={(input) => save.mutate(input)}
      onRemove={
        dialog.kind === 'edit' ? () => remove.mutate(dialog.rule.id) : undefined
      }
    />
  )
}

function AccessProjects({
  rules,
  projects,
  visibleProjects,
  permissions,
  groupFilter,
  onEdit,
}: Pick<
  ReturnType<typeof useProjectAccessRules>,
  'rules' | 'projects' | 'visibleProjects' | 'permissions' | 'groupFilter'
> & { onEdit: (rule: ProjectAccessRule) => void }) {
  return (
    <div className="shrink-0 overflow-x-auto">
      <AccessMatrix
        projects={visibleProjects}
        rules={rules.data ?? []}
        permissions={permissions.data}
        groupFilter={groupFilter}
        loading={rules.isPending || projects.isPending}
        failed={rules.isError || projects.isError || permissions.isError}
        onRetry={() => {
          void rules.refetch()
          void projects.refetch()
          void permissions.refetch()
        }}
        onEdit={onEdit}
      />
      {!projects.isPending &&
      !projects.isError &&
      visibleProjects.length === 0 ? (
        <SettingsBody>
          <EmptyState
            icon="lock"
            title={t('settings.access.accessibleProjects')}
            description={t('settings.access.explicitProjectRuleDescription')}
          />
        </SettingsBody>
      ) : null}
    </div>
  )
}

function AccessMatrix({
  projects,
  rules,
  permissions,
  groupFilter,
  loading,
  failed,
  onRetry,
  onEdit,
}: {
  projects: Awaited<ReturnType<typeof fetchProjectSummaries>>
  rules: ProjectAccessRule[]
  permissions: Awaited<ReturnType<typeof fetchMyProjectPermissions>> | undefined
  groupFilter: string
  loading: boolean
  failed: boolean
  onRetry: () => void
  onEdit: (rule: ProjectAccessRule) => void
}) {
  const phone = usePhone()

  if (failed) {
    return (
      <SettingsBody>
        <ListLoadError
          list={t('common.lists.projectAccess')}
          onRetry={onRetry}
        />
      </SettingsBody>
    )
  }

  if (loading) {
    return (
      <SettingsBody>
        <LoadingBlock label={t('settings.access.loadingProjectAccess')} />
      </SettingsBody>
    )
  }

  if (!projects.length) return null

  const names = (project: (typeof projects)[number], key: AccessKey) => (
    <RuleNames
      rules={rules.filter(
        (rule) =>
          rule.project_id === project.id &&
          rule[key] &&
          (!groupFilter || rule.group_id === groupFilter),
      )}
      onEdit={
        permissions?.get(project.id)?.can_manage
          ? (rule) => onEdit(rule)
          : undefined
      }
    />
  )

  if (phone) {
    return (
      <ul
        aria-label={t('settings.access.projectAccessMatrix')}
        className="m-0 list-none p-0"
      >
        {projects.map((project) => (
          <li
            key={project.id}
            className="flex flex-col gap-1.5 border-b border-border-subtle px-4 py-3"
          >
            <span className="text-body font-medium">{project.title}</span>
            <DescriptionList
              className="gap-y-1"
              labelWidth={72}
              items={columns.flatMap((column): [string, React.ReactNode][] =>
                rules.some(
                  (rule) => rule.project_id === project.id && rule[column.key],
                )
                  ? [[column.label, names(project, column.key)]]
                  : [],
              )}
            />
          </li>
        ))}
      </ul>
    )
  }

  // A column nobody uses in any project says nothing, so it stays out.
  const used = columns.filter((column) =>
    rules.some((rule) => rule[column.key]),
  )

  return (
    <Table aria-label={t('settings.access.projectAccessMatrix')}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('settings.access.projectColumn')}</TableHead>
          {used.map((column) => (
            <TableHead key={column.key}>{column.label}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {projects.map((project) => (
          <TableRow key={project.id}>
            <TableCell className="whitespace-normal py-1.5 align-top font-medium">
              {project.title}
            </TableCell>
            {used.map((column) => (
              <TableCell
                key={column.key}
                className="whitespace-normal py-1.5 align-top"
              >
                {names(project, column.key)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Who a set of rules names, in full. Each name opens its rule to edit. */
function RuleNames({
  rules,
  onEdit,
}: {
  rules: ProjectAccessRule[]
  onEdit?: (rule: ProjectAccessRule) => void
}) {
  if (!rules.length) return '—'

  return rules.map((rule, index) => (
    <span key={rule.id}>
      {index ? ', ' : ''}
      {onEdit ? (
        <button
          type="button"
          className="text-left hover:underline focus-visible:outline focus-visible:outline-2"
          onClick={() => onEdit(rule)}
        >
          {rule.principal_name}
        </button>
      ) : (
        rule.principal_name
      )}
    </span>
  ))
}

function AccessRequestDecision({
  request,
  canManage,
  busy,
  onDecide,
  userLabel,
}: {
  request: Awaited<ReturnType<typeof fetchProjectAccessRequests>>[number]
  canManage: boolean
  busy: boolean
  onDecide: (approve: boolean) => void
  userLabel: (id: string) => string
}) {
  if (request.status === 'pending') {
    if (!canManage) return <span>{t('settings.access.waitingApproval')}</span>

    return (
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => onDecide(true)}>
          {t('settings.access.approveEditAccess')}
        </Button>
        <Button
          size="sm"
          variant="quiet"
          disabled={busy}
          onClick={() => onDecide(false)}
        >
          {t('settings.access.deny')}
        </Button>
      </div>
    )
  }

  return (
    <span>
      {request.status === 'approved' ? 'Approved' : 'Denied'}
      {request.decided_by_user_id
        ? ` by ${userLabel(request.decided_by_user_id)}`
        : ''}
      {' · '}
      {formatDate(request.updated_at)}
    </span>
  )
}

function QaDefault({
  workspaceId,
  groups,
  canManage,
}: {
  workspaceId: string
  groups: WorkspaceGroup[]
  canManage: boolean
}) {
  const queryClient = useQueryClient()

  const defaults = useQuery({
    queryKey: workspaceAccessKeys.defaults(workspaceId),
    queryFn: () => fetchProjectAccessDefaults(dataClient),
    enabled: Boolean(workspaceId),
  })

  const save = useMutation({
    mutationFn: (groupId: string | null) =>
      setProjectAccessDefaults(dataClient, groupId),
    onSuccess: (_result, groupId) => {
      void queryClient.invalidateQueries({
        queryKey: workspaceAccessKeys.defaults(workspaceId),
      })
      toast(
        groupId
          ? t('settings.access.qaAccessDefault')
          : t('settings.access.newProjectsLonger'),
      )
    },
    onError: (error: Error) =>
      toast.error(t('settings.access.couldSaveQaToast'), {
        description: error.message,
      }),
  })

  const current = defaults.data?.qa_view_group_id ?? ''

  return (
    <div className="flex flex-col gap-1.5">
      <Field label={t('settings.access.qaGroupView')}>
        <PickerSelect
          noun="group"
          aria-label={t('settings.access.qaGroupView')}
          value={current}
          disabled={!canManage || defaults.isPending || save.isPending}
          onChange={(id) => save.mutate(id || null)}
          clearLabel={t('settings.access.group2')}
          options={groups.map((g) => ({ id: g.id, label: g.name }))}
        />
      </Field>
      <Muted>
        {defaults.isError
          ? t('settings.access.currentDefaultCould')
          : canManage
            ? t('settings.access.everyProjectCreated')
            : t('settings.access.onlyWorkspaceAdmin')}
      </Muted>
    </div>
  )
}

function RuleDialog({
  projects,
  groups,
  people,
  rule,
  busy,
  onClose,
  onSave,
  onRemove,
}: {
  projects: { id: string; title: string }[]
  groups: WorkspaceGroup[]
  people: { user_id: string; name: string; role: string }[]
  rule?: ProjectAccessRule
  busy: boolean
  onClose: () => void
  onSave: (input: Parameters<typeof setProjectAccessRule>[1]) => void
  onRemove?: () => void
}) {
  const [projectId, setProjectId] = useState(
    rule?.project_id ?? projects.at(0)?.id ?? '',
  )

  const [kind, setKind] = useState<'group' | 'user'>(
    rule?.user_id ? 'user' : 'group',
  )

  const [principalId, setPrincipalId] = useState(
    rule?.group_id ?? rule?.user_id ?? '',
  )

  const [flags, setFlags] = useState<ProjectPermissions>(
    rule ?? {
      can_view: true,
      can_edit: false,
      can_review: false,
      client_portal: false,
      can_manage: false,
    },
  )

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={
            rule ? t('settings.access.editRule') : t('settings.access.addRule2')
          }
          description={t('settings.access.changesTakeEffectDescription')}
        />
        <DialogBody>
          <Field label={t('settings.access.project2')}>
            <PickerSelect
              noun="project"
              aria-label={t('settings.access.project2')}
              disabled={Boolean(rule)}
              value={projectId}
              onChange={(id) => setProjectId(id)}
              options={projects.map((p) => projectOption(p))}
            />
          </Field>
          <Field label={t('settings.access.principalType')}>
            <Select
              aria-label={t('settings.access.principalType')}
              disabled={Boolean(rule)}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value === 'user' ? 'user' : 'group')
                setPrincipalId('')
              }}
            >
              <option value="group">{t('settings.access.group3')}</option>
              <option value="user">{t('settings.access.person')}</option>
            </Select>
          </Field>
          <Field label={kind === 'group' ? 'Group' : 'Person'}>
            <PickerSelect
              noun={kind === 'group' ? 'group' : 'person'}
              aria-label={kind === 'group' ? 'Group' : 'Person'}
              disabled={Boolean(rule)}
              value={principalId}
              onChange={(id) => setPrincipalId(id)}
              options={
                kind === 'group'
                  ? groups.map((g) => ({ id: g.id, label: g.name }))
                  : people.map((p) => personOption(p.user_id, p.name))
              }
            />
          </Field>
          {[
            ...columns,
            {
              key: 'can_manage',
              label: t('settings.access.manageProjectAccess'),
            } as const,
          ].map((c) => (
            <CheckRow
              key={c.key}
              checked={flags[c.key]}
              onCheckedChange={(checked) =>
                setFlags({ ...flags, [c.key]: checked })
              }
              title={c.label}
            />
          ))}
          <Muted>{t('settings.access.editReviewInclude')}</Muted>
        </DialogBody>
        <DialogFooter>
          {onRemove ? (
            <Button variant="danger" disabled={busy} onClick={onRemove}>
              {t('settings.access.removeRule')}
            </Button>
          ) : null}
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !projectId || !principalId}
            onClick={() =>
              onSave({
                projectId,
                principal:
                  kind === 'group'
                    ? { kind: 'group', groupId: principalId }
                    : { kind: 'user', userId: principalId },
                ...flags,
              })
            }
          >
            {t('settings.access.saveRule')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
