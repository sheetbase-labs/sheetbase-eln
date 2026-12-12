import { Checkbox } from '#/components/ui/checkbox'
import { Person } from '#/components/ui/person'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { useId, useMemo, useState } from 'react'
import type { ComponentProps } from 'react'
import { Link, getRouteApi } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { ProjectListFailure } from '#/components/projects/project-list'
import { Button } from '#/components/ui/button'
import { usePageCreate } from '#/components/shell/page-create'
import { Status } from '#/components/ui/status'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Muted, Section } from '#/components/ui/layout'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import { ListToolbar, MobileList } from '#/components/inventory/list'
import { usePhone } from '#/lib/use-phone'
import { LoadMore } from '#/components/ui/load-more'
import { isBand } from '#/components/inventory/registry-grid-data'
import type { RegistryRow } from '#/components/inventory/registry-grid-data'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { useListArrange } from '#/components/inventory/list-arrange'
import { useRowFilter } from '#/components/inventory/row-filter'
import {
  statusColumn,
  updatedColumn,
} from '#/components/inventory/list-columns'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { toast } from '#/components/ui/sonner'
import {
  SettingsBody,
  SettingsHeader,
} from '#/components/settings/settings-page'
import { JoinDomainsSection } from '#/components/settings/join-domains'
import { DirectorySyncSection } from '#/components/settings/directory-sync'
import { SignInGroupsSection } from '#/components/settings/sign-in-groups'
import { WorkspaceGroups } from '#/components/settings/workspace-groups'
import { createDataClient } from '#/lib/data-client'
import {
  assignCustomRole,
  customRoleQueryKeys,
  fetchCustomRoles,
} from '#/lib/custom-roles'
import type { CustomRole } from '#/lib/custom-roles'
import {
  absenceKeys,
  absenceOf,
  absenceState,
  fetchAbsences,
} from '#/lib/absences'
import { useUserNames } from '#/lib/user-names'
import { ChangeEmailDialog } from '#/components/settings/change-email-dialog'
import { MemberUsernameDialog } from '#/components/settings/member-username-dialog'
import { MemberSessionsDialog } from '#/components/settings/member-sessions-dialog'
import {
  HandoverDialog,
  OpenWorkNotice,
} from '#/components/settings/handover-dialog'
import type { WorkspaceCertification } from '#/lib/signature-certification'
import {
  fetchWorkspaceCertifications,
  isCurrentStatement,
  signatureCertificationQueryKeys,
} from '#/lib/signature-certification'
import {
  fetchMyProjectPermissions,
  fetchWorkspaceGroups,
  fetchWorkspaceMemberStatus,
  workspaceAccessKeys,
} from '#/lib/workspace-access'
import { emailInvitationFn } from '#/lib/invitation-email'
import { fetchProjectSummaries } from '#/components/projects/project-data'
import {
  adminQueryKeys,
  changeMemberRole,
  createInvitation,
  reissueInvitation,
  describeAdminError,
  invitationLink,
  fetchClients,
  fetchInvitations,
  fetchWorkspaceMembers,
  reinstateMember,
  removeMember,
  revokeInvitation,
  suspendMember,
  ASSIGNABLE_WORKSPACE_ROLES,
  WORKSPACE_ROLE_DESCRIPTIONS,
  WORKSPACE_ROLE_LABELS,
} from '#/lib/workspace-admin'
import type {
  InvitationProjectGrant,
  InvitedProjectLevel,
  WorkspaceMember,
  WorkspaceRole,
} from '#/lib/workspace-admin'
import { canManageSettings } from '#/lib/settings-access'
import { formatDate } from '#/lib/format-date'
import { t } from '#/copy'

const Route = getRouteApi('/settings/workspace/members')

const dataClient = createDataClient()
const roles = [...ASSIGNABLE_WORKSPACE_ROLES]

interface MemberRow {
  id: string

  memberId: string
  name: string
  username: string
  role: string
  groups: string
  training: string
  trainingBehind: boolean
  signature: string
  lastActive: string
  suspended: boolean
}

function signatureWord(
  certification: WorkspaceCertification | undefined,
  loaded: boolean,
): string {
  if (!loaded) return ''

  return certification?.revokedAt
    ? t('settings.members.signatureRevoked')
    : isCurrentStatement(certification)
      ? t('settings.members.signatureCertified')
      : certification?.verificationRequested
        ? t('settings.members.pendingVerification')
        : certification?.identityVerifiedAt
          ? t('settings.members.identityVerifiedCertified')
          : t('settings.members.certified')
}

type SendInvitation = (
  input: Parameters<typeof emailInvitationFn>[0],
) => ReturnType<typeof emailInvitationFn>

type MemberDialogState =
  | { kind: 'invite' }
  | { kind: 'groups' }
  | {
      kind: 'invite-link'
      email: string
      link: string
      reissued?: boolean

      emailed?: 'sent' | 'failed'
    }
  | {
      kind: 'role'
      userId: string
      name: string
      role: WorkspaceRole
      clientId: string | null
      customRoleId: string | null
    }
  | { kind: 'remove'; userId: string; name: string }
  | { kind: 'sessions'; userId: string; name: string }
  | { kind: 'username'; userId: string; name: string; username: string }
  | { kind: 'email'; userId: string; name: string }
  | { kind: 'suspend'; userId: string; name: string }
  | { kind: 'handover'; userId: string; name: string }
  | { kind: 'reinstate'; userId: string; name: string }
  | { kind: 'revoke'; invitationId: string; email: string }

type MemberAction =
  | {
      kind: 'role'
      userId: string
      role: WorkspaceRole
      clientId?: string | null
      customRoleId?: string | null
    }
  | { kind: 'suspend' | 'reinstate' | 'remove'; userId: string }

type InviteInput = {
  email: string
  role: WorkspaceRole
  clientId: string | null
  projectGrants: InvitationProjectGrant[]
}

export function Members({
  sendInvitation = emailInvitationFn,
}: {
  sendInvitation?: SendInvitation
}) {
  const { context } = Route.useRouteContext()

  if (context.workspace?.role === 'client_viewer') {
    return (
      <>
        <SettingsHeader title={t('settings.members.membersRoles')} />
        <div className="px-4 md:px-6">
          <EmptyState
            icon="lock"
            title={t('settings.members.onlyWorkspaceMembers')}
            description={t('settings.members.clientAccountShowsDescription')}
            action={
              <Button
                nativeButton={false}
                render={<Link to="/client-portal" />}
              >
                {t('settings.members.openClientPortal')}
              </Button>
            }
          />
        </div>
      </>
    )
  }

  return (
    <InternalMembers
      key={context.workspace?.id}
      sendInvitation={sendInvitation}
    />
  )
}

function useMemberDirectory({
  sendInvitation,
}: {
  sendInvitation: SendInvitation
}) {
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()
  const workspaceId = context.workspace?.id ?? ''
  const canManage = canManageSettings(context.workspace, 'members')

  const [dialog, setDialog] = useState<MemberDialogState | null>(
    search.invite === 'admin' && canManage ? { kind: 'invite' } : null,
  )

  const members = useQuery({
    queryKey: adminQueryKeys.members(workspaceId),
    queryFn: () => fetchWorkspaceMembers(dataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const invitations = useQuery({
    queryKey: adminQueryKeys.invitations(workspaceId),
    queryFn: () => fetchInvitations(dataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const clients = useQuery({
    queryKey: ['ui-port', 'settings', 'clients', workspaceId],
    queryFn: () => fetchClients(dataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const groups = useQuery({
    queryKey: workspaceAccessKeys.groups(workspaceId),
    queryFn: () => fetchWorkspaceGroups(dataClient),
    enabled: Boolean(workspaceId),
  })

  const memberStatus = useQuery({
    queryKey: workspaceAccessKeys.members(workspaceId),
    queryFn: () => fetchWorkspaceMemberStatus(dataClient),
    enabled: Boolean(workspaceId),
  })

  const absences = useQuery({
    queryKey: absenceKeys.all(workspaceId),
    queryFn: () => fetchAbsences(dataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const certifications = useQuery({
    queryKey: signatureCertificationQueryKeys.workspace(workspaceId),
    queryFn: () => fetchWorkspaceCertifications(dataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const customRoles = useQuery({
    queryKey: customRoleQueryKeys.list(workspaceId),
    queryFn: () => fetchCustomRoles(dataClient),
    enabled: Boolean(workspaceId),
  })

  const customRoleNames = useMemo(
    () => new Map((customRoles.data ?? []).map((r) => [r.id, r.name] as const)),
    [customRoles.data],
  )

  const clientNames = useMemo(
    () => new Map((clients.data ?? []).map((c) => [c.id, c.name] as const)),
    [clients.data],
  )

  const clientName = (clientId: string | null | undefined) =>
    (clientId ? clientNames.get(clientId) : undefined) ?? '—'

  const rows = useMemo(() => members.data ?? [], [members.data])
  const [q, setQ] = useState('')
  const [detailId, setDetailId] = useState<string | null>(null)

  const names = useUserNames(
    rows.map((m) => m.userId),
    context.user,
  )

  const grantableProjects = useQuery({
    queryKey: ['settings-members-grantable-projects', workspaceId],
    queryFn: async () => {
      const projects = await fetchProjectSummaries(workspaceId)
      const open = projects.filter((p) => !p.archivedAt)
      const permissions = await fetchMyProjectPermissions(dataClient)

      return open
        .filter((p) => permissions.get(p.id)?.can_manage)
        .map((p) => ({ id: p.id, title: p.title }))
    },
    enabled: Boolean(workspaceId) && canManage && dialog?.kind === 'invite',
    staleTime: 30_000,
  })

  const pending = (invitations.data ?? []).filter((i) => i.status === 'pending')

  const { act, invite, reissue, revoke } = useMemberManagement({
    workspaceId,
    setDialog,
    sendInvitation,
  })

  const memberRole = useMemo(
    () => rows.find((m) => m.userId === context.user.id)?.role,
    [rows, context.user.id],
  )

  const memberRows = useMemo(() => {
    const status = new Map(
      (memberStatus.data ?? []).map((s) => [s.user_id, s] as const),
    )

    const certified = new Map(
      (certifications.data ?? []).map((c) => [c.userId, c] as const),
    )

    const joined = new Map<string, string[]>()

    for (const group of groups.data ?? [])
      for (const id of group.member_ids)
        joined.set(id, [...(joined.get(id) ?? []), group.name])

    return rows.map((m): MemberRow => {
      const s = status.get(m.userId)
      const client = m.role === 'client_viewer'

      return {
        id: m.id,
        memberId: m.userId,
        name: names.userLabel(m.userId),
        username: m.username ?? '',
        role:
          (m.customRoleId && customRoleNames.has(m.customRoleId)
            ? `${customRoleNames.get(m.customRoleId)} (${WORKSPACE_ROLE_LABELS[m.role]})`
            : WORKSPACE_ROLE_LABELS[m.role]) +
          (client ? ` · ${clientNames.get(m.clientId ?? '') ?? '—'}` : ''),
        groups: (joined.get(m.userId) ?? []).join(', '),
        training: client
          ? ''
          : s
            ? s.training_overdue
              ? t('settings.members.nOverdue', { count: s.training_overdue })
              : s.training_required
                ? t('settings.members.nToRead', { count: s.training_required })
                : t('settings.members.current')
            : '',
        trainingBehind: Boolean(s?.training_overdue || s?.training_required),
        signature: client
          ? ''
          : signatureWord(certified.get(m.userId), certifications.isSuccess),
        lastActive: s?.last_active_at ?? '',
        suspended: Boolean(m.suspendedAt),
      }
    })
  }, [
    rows,
    memberStatus.data,
    certifications.data,
    certifications.isSuccess,
    groups.data,
    names,
    clientNames,
    customRoleNames,
  ])

  const memberById = useMemo(
    () => new Map(rows.map((m) => [m.id, m] as const)),
    [rows],
  )

  const detail = detailId ? memberById.get(detailId) : undefined

  const detailRow = detail
    ? memberRows.find((r) => r.id === detail.id)
    : undefined

  const needle = q.trim().toLowerCase()

  const searched = useMemo(
    () =>
      needle
        ? memberRows.filter((m) =>
            [m.name, m.username, m.role, m.groups].some((v) =>
              v.toLowerCase().includes(needle),
            ),
          )
        : memberRows,
    [memberRows, needle],
  )

  const { filter, rows: shownRows } = useRowFilter(searched, memberRows, {
    hide: ['trainingBehind', 'memberId'],
    labels: { lastActive: t('settings.members.lastActive') },
  })

  const memberColumns = useMemo<RegistryColumn<MemberRow>[]>(
    () => [
      {
        id: 'name',
        header: t('common.filter.name'),
        size: 240,
        meta: { grow: true },
        accessorFn: (m) => m.name,
        cell: ({ row }) => (
          <>
            <Person
              userId={row.original.memberId}
              name={row.original.name}
              className="mr-1.5 align-middle"
            />
            {row.original.memberId === context.user.id ? (
              <span className="text-fg-muted">{t('settings.members.you')}</span>
            ) : null}
            <AwayBadge
              absence={absenceOf(absences.data ?? [], row.original.memberId)}
              nameOf={names.userLabel}
            />
          </>
        ),
      },
      {
        id: 'role',
        header: t('settings.members.role'),
        size: 170,
        accessorFn: (m) => m.role,
        cell: ({ row }) => (
          <span className="truncate">{row.original.role}</span>
        ),
      },
      {
        id: 'groups',
        header: t('settings.members.groups'),
        size: 180,
        accessorFn: (m) => m.groups,
        cell: ({ row }) =>
          groups.isError ? (
            t('settings.members.unavailable')
          ) : row.original.groups ? (
            <span className="block truncate" title={row.original.groups}>
              {row.original.groups}
            </span>
          ) : (
            <span className="text-fg-muted">—</span>
          ),
      },
      {
        id: 'training',
        header: t('settings.members.training'),
        size: 130,
        accessorFn: (m) => m.training,
        cell: ({ row }) =>
          row.original.training ? (
            <Status tone={row.original.trainingBehind ? 'warn' : 'ok'}>
              {row.original.training}
            </Status>
          ) : (
            <span className="text-fg-muted">—</span>
          ),
      },
      statusColumn((m) =>
        m.suspended
          ? { label: t('settings.members.suspendedStatus'), tone: 'warn' }
          : { label: t('settings.members.activeStatus'), tone: 'ok' },
      ),
      updatedColumn((m) => m.lastActive, t('settings.members.lastActive')),
      {
        id: 'username',
        header: t('settings.members.username'),
        size: 140,
        accessorFn: (m) => m.username,
        meta: {
          headerClassName: 'hide-in-narrow-pane',
          cellClassName: 'hide-in-narrow-pane',
        },
        cell: ({ row }) =>
          row.original.username ? (
            <span className="mono">{row.original.username}</span>
          ) : (
            <span className="text-fg-muted">—</span>
          ),
      },
      {
        id: 'signature',
        header: t('settings.members.eSignature'),
        size: 150,
        accessorFn: (m) => m.signature,
        meta: {
          headerClassName: 'hide-in-narrow-pane',
          cellClassName: 'hide-in-narrow-pane',
        },
        cell: ({ row }) =>
          row.original.signature || <span className="text-fg-muted">—</span>,
      },
    ],
    [context.user.id, absences.data, names, groups.isError],
  )

  const arrange = useListArrange({ rows: shownRows, columns: memberColumns })

  const invitationColumns: RegistryColumn<(typeof pending)[number]>[] = [
    {
      id: 'email',
      header: 'Email',
      cell: ({ row }) => row.original.email,
    },
    {
      id: 'role',
      header: 'Role',
      cell: ({ row }) => (
        <>
          {WORKSPACE_ROLE_LABELS[row.original.role]}
          {row.original.role === 'client_viewer' ? (
            <span className="text-fg-muted">
              {' '}
              · {clientName(row.original.clientId)}
            </span>
          ) : null}
          {row.original.projectGrants.length ? (
            <span className="text-fg-muted">
              {' '}
              · {row.original.projectGrants.length}{' '}
              {row.original.projectGrants.length === 1 ? 'project' : 'projects'}
            </span>
          ) : null}
        </>
      ),
    },
    {
      id: 'expires',
      header: 'Expires',
      meta: { cellClassName: 'text-fg-muted' },
      cell: ({ row }) => formatDate(row.original.expiresAt),
    },
    {
      id: 'actions',
      header: () => (
        <span className="sr-only">{t('settings.members.actions')}</span>
      ),
      meta: {
        headerClassName: 'w-px text-right',
        cellClassName: 'w-px text-right',
      },
      cell: ({ row }) =>
        canManage ? (
          <div className="flex justify-end gap-1">
            <Button
              size="sm"
              variant="quiet"
              disabled={reissue.isPending}
              onClick={() => reissue.mutate(row.original.id)}
            >
              {t('settings.members.copyNewLink')}
            </Button>
            <Button
              size="sm"
              variant="quiet"
              disabled={revoke.isPending}
              onClick={() =>
                setDialog({
                  kind: 'revoke',
                  invitationId: row.original.id,
                  email: row.original.email,
                })
              }
            >
              {t('settings.members.revoke')}
            </Button>
          </div>
        ) : null,
    },
  ]

  return {
    context,
    search,
    workspaceId,
    canManage,
    dialog,
    setDialog,
    members,
    groups,
    clients,
    customRoles,
    rows,
    names,
    shownRows,
    detail,
    detailRow,
    pending,
    q,
    setQ,
    detailId,
    setDetailId,
    filter,
    arrange,
    memberColumns,
    invitationColumns,
    memberRole,
    grantableProjects,
    act,
    invite,
    revoke,
  }
}

/** Hands the shell's top-bar button the invite step, for whoever may manage. */
function OfferInvite({
  canManage,
  onInvite,
}: {
  canManage: boolean
  onInvite: () => void
}) {
  usePageCreate('invite', canManage ? onInvite : null)

  return null
}

function InternalMembers({
  sendInvitation,
}: {
  sendInvitation: SendInvitation
}) {
  const {
    context,
    search,
    workspaceId,
    canManage,
    dialog,
    setDialog,
    members,
    groups,
    clients,
    customRoles,
    rows,
    names,
    shownRows,
    detail,
    detailRow,
    pending,
    q,
    setQ,
    setDetailId,
    filter,
    arrange,
    memberColumns,
    invitationColumns,
    grantableProjects,
    act,
    invite,
    revoke,
  } = useMemberDirectory({ sendInvitation })

  return (
    <>
      <OfferInvite
        canManage={canManage}
        onInvite={() => setDialog({ kind: 'invite' })}
      />
      <SettingsHeader
        title={t('settings.members.membersRoles')}
        border={false}
        phoneActions="fold"
        actions={
          <>
            <Button
              nativeButton={false}
              render={<Link to="/settings/workspace/roles" />}
            >
              {t('settings.members.rolesPermissions')}
            </Button>
            {canManage ? (
              <>
                <Button
                  disabled={groups.isPending || groups.isError}
                  onClick={() => setDialog({ kind: 'groups' })}
                >
                  {t('settings.members.groups')}
                </Button>
              </>
            ) : null}
          </>
        }
      />
      <ListToolbar
        q={q}
        onSearch={setQ}
        placeholder={
          members.isError
            ? t('settings.members.searchLabel')
            : t('settings.members.searchPlaceholder', {
                count: rows.length.toLocaleString('en-GB'),
              })
        }
        label={t('settings.members.searchLabel')}
        filter={filter}
        arrange={arrange}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <MembersListArea
          failure={
            members.isError
              ? {
                  error: members.error,
                  onRetry: () => void members.refetch(),
                }
              : undefined
          }
          empty={!rows.length && !members.isLoading}
          loading={members.isLoading}
          shownCount={shownRows.length}
          arrange={arrange}
          columns={memberColumns}
          onOpen={setDetailId}
          onInvite={canManage ? () => setDialog({ kind: 'invite' }) : undefined}
        />
        <SettingsBody className="shrink-0 border-t border-border-subtle max-md:pb-20">
          <JoinDomainsSection
            workspaceId={workspaceId}
            canManage={canManage}
            ownEmail={context.user.email}
          />
          <SignInGroupsSection
            workspaceId={workspaceId}
            canManage={canManage}
          />
          <DirectorySyncSection
            workspaceId={workspaceId}
            canManage={canManage}
          />
          <Section
            title={t('settings.members.invitations')}
            count={pending.length}
          >
            {pending.length ? (
              <TableBox>
                <RegistryGrid
                  label={t('settings.members.pendingInvitations')}
                  rows={pending}
                  columns={invitationColumns}
                  getRowId={(invitation) => invitation.id}
                  selectable={false}
                />
              </TableBox>
            ) : (
              <Muted>{t('settings.members.pendingInvitations2')}</Muted>
            )}
          </Section>
        </SettingsBody>
      </div>

      {detail && detailRow ? (
        <MemberDetailDialog
          member={detail}
          row={detailRow}
          isYou={detail.userId === context.user.id}
          canManage={canManage}
          setDialog={setDialog}
          onClose={() => setDetailId(null)}
        />
      ) : null}

      <MembersDialog
        dialog={dialog}
        setDialog={setDialog}
        workspaceId={workspaceId}
        groups={groups.data ?? []}
        rows={rows}
        names={names}
        clients={clients.data ?? []}
        customRoles={customRoles.data ?? []}
        projects={grantableProjects.data ?? []}
        initialRole={search.invite === 'admin' ? 'admin' : 'viewer'}
        act={act}
        invite={invite}
        revoke={revoke}
      />
    </>
  )
}

function MembersListArea({
  failure,
  empty,
  loading,
  shownCount,
  arrange,
  columns,
  onOpen,
  onInvite,
}: {
  failure: { error: unknown; onRetry: () => void } | undefined
  empty: boolean
  loading: boolean
  shownCount: number
  arrange: ListArrange<MemberRow>
  columns: RegistryColumn<MemberRow>[]
  onOpen: (id: string) => void
  onInvite: (() => void) | undefined
}) {
  const phone = usePhone()

  // A failed load is not an empty workspace: say so, with a way to retry.
  if (failure)
    return (
      <div className="px-4 py-4 md:px-6">
        <ProjectListFailure
          error={failure.error}
          what={t('settings.members.theMembers')}
          onRetry={failure.onRetry}
        />
      </div>
    )

  if (empty)
    return (
      <div className="px-4 py-4 md:px-6">
        <EmptyState
          icon="user"
          title={t('settings.members.members2')}
          description={t('settings.members.invitePeopleWorkDescription')}
          action={
            onInvite ? (
              <Button variant="primary" onClick={onInvite}>
                {t('settings.members.invitePeople')}
              </Button>
            ) : undefined
          }
        />
      </div>
    )

  if (phone)
    return (
      <MemberPhoneList rows={arrange.rows} onOpen={onOpen} loading={loading} />
    )

  return (
    <div
      className="shrink-0"
      style={{
        height: `min(${Math.max(shownCount, 3) * 33 + 40}px, 62dvh)`,
      }}
    >
      <RegistryGrid
        label={t('settings.members.members')}
        {...arrange.grid}
        columns={columns}
        getRowId={(member) => member.id}
        onRowClick={(member) => onOpen(member.id)}
        isLoading={loading}
        stableWidths
      />
    </div>
  )
}

const PHONE_PAGE = 60

function MemberPhoneList({
  rows,
  onOpen,
  loading,
}: {
  rows: RegistryRow<MemberRow>[]
  onOpen: (id: string) => void
  loading: boolean
}) {
  const [shown, setShown] = useState(PHONE_PAGE)
  const members = rows.filter((row): row is MemberRow => !isBand(row))

  if (loading) return null

  return (
    <div>
      <MobileList
        label={t('settings.members.members')}
        items={members.slice(0, shown).map((m) => ({
          key: m.id,
          title: m.name,
          id: m.username || undefined,
          sub: [m.role, m.groups].filter(Boolean).join(' · '),
          status: m.suspended ? (
            <Status tone="warn">{t('settings.members.suspendedStatus')}</Status>
          ) : m.trainingBehind ? (
            <Status tone="warn">{m.training}</Status>
          ) : null,
          onSelect: () => onOpen(m.id),
        }))}
      />
      <LoadMore
        label={t('settings.members.members')}
        hasMore={members.length > shown}
        onLoadMore={() => setShown((n) => n + PHONE_PAGE)}
      />
    </div>
  )
}

function MemberDetailDialog({
  member,
  row,
  isYou,
  canManage,
  setDialog,
  onClose,
}: {
  member: WorkspaceMember
  row: MemberRow
  isYou: boolean
  canManage: boolean
  setDialog: (dialog: MemberDialogState) => void
  onClose: () => void
}) {
  const identity = { userId: member.userId, name: row.name }

  const actions: Array<{
    label: string
    dialog: MemberDialogState
    danger?: boolean
  }> = [
    {
      label: t('settings.members.changeRole2'),
      dialog: {
        kind: 'role',
        ...identity,
        role: member.role,
        clientId: member.clientId ?? null,
        customRoleId: member.customRoleId ?? null,
      },
    },
    {
      label: t('settings.members.sessions'),
      dialog: { kind: 'sessions', ...identity },
    },
    {
      label: t('settings.members.username'),
      dialog: {
        kind: 'username',
        ...identity,
        username: member.username ?? '',
      },
    },
    {
      label: t('settings.members.changeEmail'),
      dialog: { kind: 'email', ...identity },
    },
    {
      label: t('people.handover.menu'),
      dialog: { kind: 'handover', ...identity },
    },
    member.suspendedAt
      ? {
          label: t('settings.members.reinstate'),
          dialog: { kind: 'reinstate', ...identity },
        }
      : {
          label: t('settings.members.suspend'),
          dialog: { kind: 'suspend', ...identity },
        },
    {
      label: t('common.actions.remove'),
      dialog: { kind: 'remove', ...identity },
      danger: true,
    },
  ]

  const facts: Array<[string, string]> = [
    [t('settings.members.role'), row.role],
    [t('settings.members.username'), row.username],
    [t('settings.members.groups'), row.groups],
    [t('settings.members.training'), row.training],
    [t('settings.members.eSignature'), row.signature],
    [
      t('settings.members.lastActive'),
      row.lastActive ? formatDate(row.lastActive, { time: true }) : '',
    ],
  ]

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={
            <Person userId={member.userId} name={row.name} size="sm">
              {isYou ? (
                <span className="text-fg-muted">
                  {t('settings.members.you')}
                </span>
              ) : null}
              {member.suspendedAt ? (
                <span className="text-warn-text">
                  {t('settings.members.suspended')}
                </span>
              ) : null}
            </Person>
          }
        />
        <DialogBody>
          <dl className="m-0 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-body">
            {facts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-fg-muted">{label}</dt>
                <dd className="m-0 min-w-0 break-words">{value || '—'}</dd>
              </div>
            ))}
          </dl>
          {canManage && !isYou ? (
            <div
              role="group"
              aria-label={t('settings.members.actions')}
              className="flex flex-wrap gap-2"
            >
              {actions.map((action) => (
                <Button
                  key={action.dialog.kind}
                  size="sm"
                  variant={action.danger ? 'danger' : 'secondary'}
                  onClick={() => {
                    onClose()
                    setDialog(action.dialog)
                  }}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.close')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function useMemberManagement({
  workspaceId,
  setDialog,
  sendInvitation,
}: {
  workspaceId: string
  setDialog: (dialog: MemberDialogState | null) => void
  sendInvitation: SendInvitation
}) {
  const queryClient = useQueryClient()

  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: adminQueryKeys.members(workspaceId),
    })
    void queryClient.invalidateQueries({
      queryKey: adminQueryKeys.invitations(workspaceId),
    })
  }

  const act = useMutation({
    mutationFn: async (input: MemberAction) => {
      switch (input.kind) {
        case 'role':
          if (input.customRoleId)
            return assignCustomRole(
              dataClient,
              input.userId,
              input.customRoleId,
            )

          return changeMemberRole(dataClient, {
            workspaceId,
            userId: input.userId,
            newRole: input.role,
            clientId: input.clientId ?? null,
          })
        case 'suspend':
          return suspendMember(dataClient, {
            workspaceId,
            userId: input.userId,
          })
        case 'reinstate':
          return reinstateMember(dataClient, {
            workspaceId,
            userId: input.userId,
          })
        case 'remove':
          return removeMember(dataClient, { workspaceId, userId: input.userId })
      }
    },
    onSuccess: (_result, input) => {
      invalidate()
      setDialog(null)
      toast(
        input.kind === 'remove'
          ? t('settings.members.memberRemoved')
          : input.kind === 'suspend'
            ? t('settings.members.memberSuspended')
            : input.kind === 'reinstate'
              ? t('settings.members.memberReinstated')
              : t('settings.members.roleChanged'),
      )
    },
    onError: (error) =>
      toast.error(t('settings.members.couldChangeMemberToast'), {
        description:
          error instanceof Error
            ? error.message
            : t('settings.members.databaseRefused'),
      }),
  })

  const emailInvitation = async (result: {
    invitation: { id: string }
    token: string
  }): Promise<'sent' | 'failed' | undefined> => {
    try {
      const outcome = await sendInvitation({
        data: {
          workspaceId,
          invitationId: result.invitation.id,
          token: result.token,
        },
      })

      if (outcome.sent) return 'sent'

      return outcome.reason === 'send_failed' ? 'failed' : undefined
    } catch {
      return 'failed'
    }
  }

  const invite = useMutation({
    mutationFn: (input: InviteInput) =>
      createInvitation(dataClient, {
        workspaceId,
        ...input,
        expiresAfterDays: 7,
      }).then(async (result) => ({
        ...result,
        emailed: await emailInvitation(result),
      })),
    onSuccess: (result) => {
      invalidate()

      setDialog({
        kind: 'invite-link',
        email: result.invitation.email,
        link: invitationLink(window.location.origin, result.token),
        emailed: result.emailed,
      })
    },
    onError: (error) =>
      toast.error(t('settings.members.couldInviteToast'), {
        description: describeAdminError(error),
      }),
  })

  const reissue = useMutation({
    mutationFn: (invitationId: string) =>
      reissueInvitation(dataClient, { workspaceId, invitationId }).then(
        async (result) => ({
          ...result,
          emailed: await emailInvitation(result),
        }),
      ),
    onSuccess: (result) => {
      invalidate()
      setDialog({
        kind: 'invite-link',
        email: result.invitation.email,
        link: invitationLink(window.location.origin, result.token),
        reissued: true,
        emailed: result.emailed,
      })
    },
    onError: (error) =>
      toast.error(t('settings.members.couldMakeNewToast'), {
        description: describeAdminError(error),
      }),
  })

  const revoke = useMutation({
    mutationFn: (invitationId: string) =>
      revokeInvitation(dataClient, { workspaceId, invitationId }),
    onSuccess: () => {
      invalidate()
      setDialog(null)
      toast(t('settings.members.invitationRevokedToast'))
    },
    onError: (error) =>
      toast.error(t('settings.members.couldRevokeToast'), {
        description:
          error instanceof Error
            ? error.message
            : t('settings.members.databaseRefused'),
      }),
  })

  return { act, invite, reissue, revoke }
}

function MembersDialog({
  dialog,
  setDialog,
  workspaceId,
  groups,
  rows,
  names,
  clients,
  customRoles,
  projects,
  initialRole,
  act,
  invite,
  revoke,
}: {
  dialog: MemberDialogState | null
  setDialog: (dialog: MemberDialogState | null) => void
  workspaceId: string
  groups: ComponentProps<typeof WorkspaceGroups>['groups']
  rows: Awaited<ReturnType<typeof fetchWorkspaceMembers>>
  names: Pick<ReturnType<typeof useUserNames>, 'userLabel'>
  clients: ComponentProps<typeof InviteDialog>['clients']
  customRoles: readonly CustomRole[]
  projects: ComponentProps<typeof InviteDialog>['projects']
  initialRole: WorkspaceRole
  act: { isPending: boolean; mutate: (input: MemberAction) => void }
  invite: { isPending: boolean; mutate: (input: InviteInput) => void }
  revoke: { isPending: boolean; mutate: (invitationId: string) => void }
}) {
  if (!dialog) return null

  switch (dialog.kind) {
    case 'groups':
      return (
        <WorkspaceGroups
          workspaceId={workspaceId}
          groups={groups}
          people={rows
            .filter((m) => !m.suspendedAt)
            .map((m) => ({ id: m.userId, name: names.userLabel(m.userId) }))}
          onClose={() => setDialog(null)}
        />
      )
    case 'sessions':
      return (
        <MemberSessionsDialog
          workspaceId={workspaceId}
          userId={dialog.userId}
          name={dialog.name}
          onClose={() => setDialog(null)}
        />
      )
    case 'username':
      return (
        <MemberUsernameDialog
          workspaceId={workspaceId}
          userId={dialog.userId}
          name={dialog.name}
          current={dialog.username}
          onClose={() => setDialog(null)}
        />
      )
    case 'email':
      return (
        <ChangeEmailDialog
          workspaceId={workspaceId}
          userId={dialog.userId}
          name={dialog.name}
          onClose={() => setDialog(null)}
        />
      )
    case 'invite-link':
      return (
        <InviteLinkDialog
          email={dialog.email}
          link={dialog.link}
          reissued={dialog.reissued}
          emailed={dialog.emailed}
          onClose={() => setDialog(null)}
        />
      )
    case 'invite':
      return (
        <InviteDialog
          initialRole={initialRole}
          clients={clients}
          projects={projects}
          busy={invite.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(email, role, clientId, projectGrants) =>
            invite.mutate({ email, role, clientId, projectGrants })
          }
        />
      )
    case 'role':
      return (
        <RoleDialog
          clients={clients}
          name={dialog.name}
          current={dialog.role}
          currentClientId={dialog.clientId}
          customRoles={customRoles}
          currentCustomRoleId={dialog.customRoleId}
          busy={act.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(role, clientId, customRoleId) =>
            act.mutate({
              kind: 'role',
              userId: dialog.userId,
              role,
              clientId,
              customRoleId,
            })
          }
        />
      )
    case 'remove':
      return (
        <Dialog open onOpenChange={(o) => (o ? undefined : setDialog(null))}>
          <DialogContent className="w-[min(480px,calc(100vw-32px))]">
            <DialogHeader
              title={t('settings.members.remove', { name: dialog.name })}
              description={t('settings.members.accessEndsNowDescription')}
            />
            <DialogBody>
              <OpenWorkNotice
                workspaceId={workspaceId}
                userId={dialog.userId}
                name={dialog.name}
                onHandOver={() =>
                  setDialog({
                    kind: 'handover',
                    userId: dialog.userId,
                    name: dialog.name,
                  })
                }
              />
            </DialogBody>
            <DialogFooter>
              <DialogClose render={<Button />}>
                {t('common.actions.cancel')}
              </DialogClose>
              <Button
                variant="danger-fill"
                disabled={act.isPending}
                onClick={() =>
                  act.mutate({ kind: 'remove', userId: dialog.userId })
                }
              >
                {t('common.actions.remove')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )
    case 'suspend':
      return (
        <MembershipConfirmDialog
          kind="suspend"
          name={dialog.name}
          openWork={
            <OpenWorkNotice
              workspaceId={workspaceId}
              userId={dialog.userId}
              name={dialog.name}
              onHandOver={() =>
                setDialog({
                  kind: 'handover',
                  userId: dialog.userId,
                  name: dialog.name,
                })
              }
            />
          }
          busy={act.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={() =>
            act.mutate({ kind: 'suspend', userId: dialog.userId })
          }
        />
      )
    case 'handover':
      return (
        <HandoverDialog
          workspaceId={workspaceId}
          userId={dialog.userId}
          name={dialog.name}
          candidates={rows
            .filter(
              (m) =>
                m.userId !== dialog.userId &&
                !m.suspendedAt &&
                m.role !== 'viewer' &&
                m.role !== 'client_viewer',
            )
            .map((m) => ({ id: m.userId, label: names.userLabel(m.userId) }))}
          onClose={() => setDialog(null)}
        />
      )
    case 'reinstate':
      return (
        <MembershipConfirmDialog
          kind="reinstate"
          name={dialog.name}
          busy={act.isPending}
          onCancel={() => setDialog(null)}
          onConfirm={() =>
            act.mutate({ kind: 'reinstate', userId: dialog.userId })
          }
        />
      )
    case 'revoke':
      return (
        <ConfirmDialog
          open
          onOpenChange={(o) => (o ? undefined : setDialog(null))}
        >
          <ConfirmDialogContent>
            <ConfirmDialogHeader>
              <ConfirmDialogTitle>
                {t('settings.members.revokeInvitation', {
                  email: dialog.email,
                })}
              </ConfirmDialogTitle>
              <ConfirmDialogDescription>
                {t('settings.members.invitationLinkStops')}
              </ConfirmDialogDescription>
            </ConfirmDialogHeader>
            <ConfirmDialogFooter>
              <ConfirmDialogCancel disabled={revoke.isPending}>
                {t('common.actions.cancel')}
              </ConfirmDialogCancel>
              <ConfirmDialogAction
                variant="danger-fill"
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(dialog.invitationId)}
              >
                {t('settings.members.revokeInvitation2')}
              </ConfirmDialogAction>
            </ConfirmDialogFooter>
          </ConfirmDialogContent>
        </ConfirmDialog>
      )
  }
}

function AwayBadge({
  absence,
  nameOf,
}: {
  absence: ReturnType<typeof absenceOf>
  nameOf: (userId: string) => string
}) {
  if (!absence || absenceState(absence) !== 'away') return null
  const date = formatDate(absence.endsOn, { year: false })

  return (
    <span className="text-fg-muted">
      {' · '}
      {absence.delegateUserId
        ? t('people.away.badgeCovered', {
            date,
            name: nameOf(absence.delegateUserId),
          })
        : t('people.away.badge', { date })}
    </span>
  )
}

function MembershipConfirmDialog({
  kind,
  name,
  openWork,
  busy,
  onCancel,
  onConfirm,
}: {
  kind: 'suspend' | 'reinstate'
  name: string

  openWork?: React.ReactNode
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const suspending = kind === 'suspend'

  return (
    <ConfirmDialog open onOpenChange={(o) => (o ? undefined : onCancel())}>
      <ConfirmDialogContent>
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>
            {suspending
              ? t('settings.members.suspend2', { name })
              : t('settings.members.reinstate2', { name })}
          </ConfirmDialogTitle>
          <ConfirmDialogDescription>
            {suspending
              ? t('settings.members.theyLoseAccess')
              : t('settings.members.theyRegainAccess')}
          </ConfirmDialogDescription>
        </ConfirmDialogHeader>
        {suspending ? openWork : null}
        <ConfirmDialogFooter>
          <ConfirmDialogCancel disabled={busy}>
            {t('common.actions.cancel')}
          </ConfirmDialogCancel>
          <ConfirmDialogAction
            variant={suspending ? 'danger-fill' : 'primary'}
            disabled={busy}
            onClick={onConfirm}
          >
            {suspending ? 'Suspend' : 'Reinstate'}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}

const INVITED_PROJECT_LEVELS: { value: InvitedProjectLevel; label: string }[] =
  [
    { value: 'editor', label: t('settings.members.editor') },
    { value: 'reviewer', label: t('settings.members.reviewer') },
    { value: 'viewer', label: t('settings.members.viewer') },
    { value: 'owner', label: t('settings.members.owner') },
  ]

function InviteDialog({
  initialRole,
  clients,
  projects,
  busy,
  onClose,
  onSubmit,
}: {
  initialRole: WorkspaceRole
  clients: { id: string; code: string; name: string }[]

  projects: { id: string; title: string }[]
  busy: boolean
  onClose: () => void
  onSubmit: (
    email: string,
    role: WorkspaceRole,
    clientId: string | null,
    projectGrants: InvitationProjectGrant[],
  ) => void
}) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<WorkspaceRole>(initialRole)
  const [clientId, setClientId] = useState(() => clients.at(0)?.id ?? '')
  const [projectIds, setProjectIds] = useState<ReadonlySet<string>>(new Set())

  const [projectLevel, setProjectLevel] = useState<InvitedProjectLevel | null>(
    null,
  )

  const level: InvitedProjectLevel =
    projectLevel ?? (role === 'viewer' ? 'viewer' : 'editor')

  const [emailUsed, setEmailUsed] = useState(false)
  const emailErrorId = useId()
  const emailValid = /.+@.+\..+/.test(email.trim())
  const error = emailValid || !emailUsed ? undefined : 'Enter an email address.'

  const clientError =
    role === 'client_viewer' && !clientId ? 'Choose a client.' : undefined

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('settings.members.inviteSomeone')}
          description={t('settings.members.getOneTimeDescription')}
        />
        <DialogBody>
          <Field
            label={t('settings.members.emailAddress')}
            required
            error={error ? <span id={emailErrorId}>{error}</span> : undefined}
          >
            <Input
              value={email}
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? emailErrorId : undefined}
              onChange={(e) => {
                setEmail(e.target.value)
                setEmailUsed(true)
              }}
              onBlur={() => setEmailUsed(true)}
              placeholder="name@cdmo.example"
            />
          </Field>
          <Field label={t('settings.members.role')}>
            <Select
              value={role}
              onChange={(e) =>
                setRole(
                  z.enum(ASSIGNABLE_WORKSPACE_ROLES).parse(e.target.value),
                )
              }
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {WORKSPACE_ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          {role === 'client_viewer' ? (
            <Field
              label={t('settings.members.client')}
              required
              error={clientError}
            >
              <PickerSelect
                noun="client"
                value={clientId}
                onChange={(id) => setClientId(id)}
                placeholder={t('settings.members.chooseClient')}
                options={clients.map((c) => ({
                  id: c.id,
                  identifier: c.code,
                  label: c.name,
                }))}
              />
            </Field>
          ) : null}
          <Muted>{WORKSPACE_ROLE_DESCRIPTIONS[role]}</Muted>
          {role !== 'client_viewer' && projects.length > 0 ? (
            <InvitationProjects
              projects={projects}
              projectIds={projectIds}
              onProjectsChange={setProjectIds}
              level={level}
              onLevelChange={setProjectLevel}
            />
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !emailValid || Boolean(clientError)}
            onClick={() =>
              onSubmit(
                email.trim(),
                role,
                role === 'client_viewer' ? clientId : null,
                role === 'client_viewer'
                  ? []
                  : [...projectIds].map((project_id) => ({
                      project_id,
                      access_level: level,
                    })),
              )
            }
          >
            {t('settings.members.createInvitationLink')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function InvitationProjects({
  projects,
  projectIds,
  onProjectsChange,
  level,
  onLevelChange,
}: {
  projects: ComponentProps<typeof InviteDialog>['projects']
  projectIds: ReadonlySet<string>
  onProjectsChange: (ids: ReadonlySet<string>) => void
  level: InvitedProjectLevel
  onLevelChange: (level: InvitedProjectLevel) => void
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1 text-label font-medium">
        {t('settings.members.addProjects')}
      </legend>
      <Muted>{t('settings.members.theyJoinProjects')}</Muted>
      <div className="flex max-h-40 flex-col gap-1 overflow-auto">
        {projects.map((project) => (
          <label key={project.id} className="flex items-center gap-2 text-body">
            <Checkbox
              checked={projectIds.has(project.id)}
              onCheckedChange={(checked) => {
                const next = new Set(projectIds)

                if (checked) next.add(project.id)
                else next.delete(project.id)
                onProjectsChange(next)
              }}
            />
            {project.title}
          </label>
        ))}
      </div>
      {projectIds.size > 0 ? (
        <Field label={t('settings.members.accessProjects')}>
          <Select
            value={level}
            onChange={(event) =>
              onLevelChange(
                z
                  .enum(['owner', 'editor', 'reviewer', 'viewer'])
                  .parse(event.target.value),
              )
            }
          >
            {INVITED_PROJECT_LEVELS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
    </fieldset>
  )
}

function InviteLinkDialog({
  email,
  link,
  reissued = false,
  emailed,
  onClose,
}: {
  email: string
  link: string

  reissued?: boolean

  emailed?: 'sent' | 'failed'
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={
            emailed === 'sent'
              ? t('settings.members.sendLinkInviteeEmailed', { email })
              : t('settings.members.sendLinkInvitee')
          }
          description={`${t(
            emailed === 'sent'
              ? 'settings.members.invitationEmailedHint'
              : emailed === 'failed'
                ? 'settings.members.invitationEmailFailedHint'
                : 'settings.members.invitationLinkHint',
            { email },
          )}${reissued ? t('settings.members.invitationLinkReissued') : ''}`}
        />
        <DialogBody>
          <Field label={t('settings.members.invitationLink')}>
            <Input readOnly value={link} onFocus={(e) => e.target.select()} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button
            onClick={() => {
              void navigator.clipboard.writeText(link).then(() => {
                setCopied(true)
              })
            }}
          >
            {copied ? 'Copied' : t('common.actions.copyLink')}
          </Button>
          <DialogClose render={<Button variant="primary" />}>
            {t('common.actions.done')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RoleDialog({
  clients,
  name,
  current,
  currentClientId,
  customRoles,
  currentCustomRoleId,
  busy,
  onClose,
  onSubmit,
}: {
  clients: { id: string; code: string; name: string }[]
  name: string
  current: WorkspaceRole
  currentClientId: string | null
  customRoles: readonly CustomRole[]
  currentCustomRoleId: string | null
  busy: boolean
  onClose: () => void
  onSubmit: (
    role: WorkspaceRole,
    clientId: string | null,
    customRoleId: string | null,
  ) => void
}) {
  const [role, setRole] = useState<WorkspaceRole>(current)
  const [customRoleId, setCustomRoleId] = useState(currentCustomRoleId)

  const choice = customRoleId ? `custom:${customRoleId}` : role

  const pickRole = (value: string) => {
    if (value.startsWith('custom:')) {
      const picked = customRoles.find((r) => `custom:${r.id}` === value)

      if (!picked) return
      setCustomRoleId(picked.id)
      setRole(z.enum(ASSIGNABLE_WORKSPACE_ROLES).parse(picked.base_role))

      return
    }

    setCustomRoleId(null)
    setRole(z.enum(ASSIGNABLE_WORKSPACE_ROLES).parse(value))
  }

  const [clientId, setClientId] = useState(
    currentClientId ?? clients.at(0)?.id ?? '',
  )

  const clientError =
    role === 'client_viewer' && !clientId ? 'Choose a client.' : undefined

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('settings.members.changeRole', { name })}
          description={`${WORKSPACE_ROLE_LABELS[current]} → ${WORKSPACE_ROLE_LABELS[role]}`}
        />
        <DialogBody>
          <Field label={t('settings.members.role')}>
            <Select value={choice} onChange={(e) => pickRole(e.target.value)}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {WORKSPACE_ROLE_LABELS[r]}
                </option>
              ))}
              {customRoles.map((r) => (
                <option key={r.id} value={`custom:${r.id}`}>
                  {t('settings.members.customRoleOption', {
                    name: r.name,
                    base: WORKSPACE_ROLE_LABELS[
                      z.enum(ASSIGNABLE_WORKSPACE_ROLES).parse(r.base_role)
                    ],
                  })}
                </option>
              ))}
            </Select>
          </Field>
          {role === 'client_viewer' ? (
            <Field
              label={t('settings.members.client')}
              required
              error={clientError}
            >
              <PickerSelect
                noun="client"
                value={clientId}
                onChange={(id) => setClientId(id)}
                placeholder={t('settings.members.chooseClient')}
                options={clients.map((c) => ({
                  id: c.id,
                  identifier: c.code,
                  label: c.name,
                }))}
              />
            </Field>
          ) : null}
          <Muted>{WORKSPACE_ROLE_DESCRIPTIONS[role]}</Muted>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={
              busy ||
              Boolean(clientError) ||
              (role === current &&
                customRoleId === currentCustomRoleId &&
                (role !== 'client_viewer' || clientId === currentClientId))
            }
            onClick={() =>
              onSubmit(
                role,
                role === 'client_viewer' ? clientId : null,
                customRoleId,
              )
            }
          >
            {t('settings.members.changeRole2')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
