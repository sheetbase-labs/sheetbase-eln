import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { Notice } from '#/components/ui/alert'
import { Checkbox } from '#/components/ui/checkbox'
import { Select } from '#/components/ui/select'
import { Tooltip } from '#/components/ui/tooltip'
import { TableBox } from '#/components/ui/table'
import { createDataClient } from '#/lib/data-client'
import { customRoleQueryKeys, fetchCustomRoles } from '#/lib/custom-roles'
import {
  MEMBER_CLASS_ROLES,
  ROLE_PLAIN_DESCRIPTIONS,
  SETTINGS_AREAS,
  SETTINGS_AREA_LABELS,
  SETTINGS_LEVEL_LABELS,
  WORK_PERMISSIONS,
  customRoleKey,
  settingsLevelFor,
  workPermissionAllowed,
} from '#/lib/settings-access'
import type {
  WorkPermission,
  SettingsAccessRow,
  SettingsLevel,
} from '#/lib/settings-access'
import { describeAdminError } from '#/lib/workspace-admin'
import { CustomRolesSection } from './custom-roles'
import { t } from '#/copy'
import { Section, SectionLayout } from '#/components/ui/layout'

const dataClient = createDataClient()

const queryKey = (workspaceId: string) =>
  ['settings-access', workspaceId] as const

const COLUMNS: Array<{ label: string; roles: string[] }> = [
  { label: t('settings.rolesAndPermissions.admin'), roles: ['admin'] },
  { label: t('settings.rolesAndPermissions.dataSteward'), roles: ['steward'] },
  {
    label: t('settings.rolesAndPermissions.scientist'),
    roles: [...MEMBER_CLASS_ROLES],
  },
  { label: t('settings.rolesAndPermissions.analyst'), roles: ['analyst'] },
  { label: t('settings.rolesAndPermissions.reviewer'), roles: ['reviewer'] },
  { label: t('settings.rolesAndPermissions.viewer'), roles: ['viewer'] },
]

const ROLE_ROWS: Array<{ label: string; key: string }> = [
  { label: t('settings.rolesAndPermissions.workspaceAdmin'), key: 'owner' },
  { label: t('settings.rolesAndPermissions.admin'), key: 'admin' },
  { label: t('settings.rolesAndPermissions.dataSteward'), key: 'steward' },
  { label: t('settings.rolesAndPermissions.scientist'), key: 'scientist' },
  { label: t('settings.rolesAndPermissions.analyst'), key: 'analyst' },
  { label: t('settings.rolesAndPermissions.reviewer'), key: 'reviewer' },
  { label: t('settings.rolesAndPermissions.viewer'), key: 'viewer' },
  {
    label: t('settings.rolesAndPermissions.clientViewer'),
    key: 'client_viewer',
  },
]

const workLabel = (permission: WorkPermission) =>
  t(`settings.rolesAndPermissions.work_${permission}`)

const workHint = (permission: WorkPermission) =>
  t(`settings.rolesAndPermissions.work_${permission}_hint`)

interface PermissionColumn {
  id: string
  label: string
  roles: string[]
  base: string
  customId: string | undefined
}

function LevelSelect({
  area,
  column,
  rows,
  disabled,
  onChange,
}: {
  area: (typeof SETTINGS_AREAS)[number]
  column: PermissionColumn
  rows: SettingsAccessRow[]
  disabled: boolean
  onChange: (area: string, level: SettingsLevel) => void
}) {
  return (
    <Select
      size="sm"
      className="w-24"
      aria-label={`${SETTINGS_AREA_LABELS[area]}, ${column.label}`}
      value={settingsLevelFor(area, column.base, rows, column.customId)}
      disabled={disabled}
      onChange={(e) => {
        const level = (['none', 'view', 'manage'] as const).find(
          (option) => option === e.target.value,
        )

        if (level) onChange(area, level)
      }}
    >
      {(['none', 'view', 'manage'] as const).map((level) => (
        <option key={level} value={level}>
          {SETTINGS_LEVEL_LABELS[level]}
        </option>
      ))}
    </Select>
  )
}

export function RolesAndPermissions({
  workspaceId,
  canEdit,
}: {
  workspaceId: string

  canEdit: boolean
}) {
  const queryClient = useQueryClient()

  const stored = useQuery({
    queryKey: queryKey(workspaceId),
    enabled: Boolean(workspaceId),
    queryFn: () =>
      dataClient.list<SettingsAccessRow>(
        'settings_access',
        '?select=area,role,level',
      ),
  })

  const rows = stored.data ?? []

  const customRoles = useQuery({
    queryKey: customRoleQueryKeys.list(workspaceId),
    enabled: Boolean(workspaceId),
    queryFn: () => fetchCustomRoles(dataClient),
  })

  // The built-in roles, then a column of its own for each custom role.
  const roleColumns2: PermissionColumn[] = [
    ...COLUMNS.map((c) => ({
      id: c.roles[0],
      label: c.label,
      roles: c.roles,
      base: c.roles[0],
      customId: undefined,
    })),
    ...(customRoles.data ?? []).map((r) => ({
      id: `custom-${r.id}`,
      label: r.name,
      roles: [customRoleKey(r.id)],
      base: r.base_role,
      customId: r.id,
    })),
  ]

  const save = useMutation({
    mutationFn: async (input: {
      area: string
      roles: string[]
      level: SettingsLevel
    }) => {
      await Promise.all(
        input.roles.map((role) =>
          dataClient.rpc('set_settings_access', {
            p_workspace_id: workspaceId,
            p_area: input.area,
            p_role: role,
            p_level: input.level,
          }),
        ),
      )
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKey(workspaceId) }),
  })

  const roleColumns: RegistryColumn<
    (typeof ROLE_ROWS)[number] & { id: string }
  >[] = [
    {
      id: 'role',
      header: t('settings.rolesAndPermissions.role'),
      size: 200,
      accessorFn: (r) => r.label,
      cell: ({ row }) => (
        <span className="font-medium text-fg">{row.original.label}</span>
      ),
    },
    {
      id: 'what',
      header: t('settings.rolesAndPermissions.whatThey'),
      accessorFn: (r) => ROLE_PLAIN_DESCRIPTIONS[r.key],
      cell: ({ row }) => {
        const text = ROLE_PLAIN_DESCRIPTIONS[row.original.key]

        return (
          <span
            className="block max-w-[44rem] truncate text-fg-muted"
            title={text}
          >
            {text}
          </span>
        )
      },
    },
  ]

  type AreaLine = { id: string; area: (typeof SETTINGS_AREAS)[number] }

  const areaColumns: RegistryColumn<AreaLine>[] = [
    {
      id: 'section',
      header: t('settings.rolesAndPermissions.section'),
      accessorFn: (r) => SETTINGS_AREA_LABELS[r.area],
    },
    {
      id: 'workspace-admin',
      header: t('settings.rolesAndPermissions.workspaceAdmin'),
      enableSorting: false,
      cell: () => (
        <span className="text-fg-muted">{SETTINGS_LEVEL_LABELS.manage}</span>
      ),
    },
    ...roleColumns2.map((c): RegistryColumn<AreaLine> => ({
      id: c.id,
      header: c.label,
      enableSorting: false,
      cell: ({ row }) => (
        <LevelSelect
          area={row.original.area}
          column={c}
          rows={rows}
          disabled={!canEdit || save.isPending}
          onChange={(area, level) =>
            save.mutate({ area, roles: c.roles, level })
          }
        />
      ),
    })),
  ]

  type WorkLine = { id: string; permission: WorkPermission }

  const workColumns: RegistryColumn<WorkLine>[] = [
    {
      id: 'kind',
      header: t('settings.rolesAndPermissions.workKind'),
      accessorFn: (r) => workLabel(r.permission),
      cell: ({ row }) => (
        <Tooltip content={workHint(row.original.permission)}>
          <span className="cursor-default">
            {workLabel(row.original.permission)}
          </span>
        </Tooltip>
      ),
    },
    {
      id: 'workspace-admin',
      header: t('settings.rolesAndPermissions.workspaceAdmin'),
      enableSorting: false,
      cell: () => (
        <span className="text-fg-muted">
          {t('settings.rolesAndPermissions.workAlways')}
        </span>
      ),
    },
    ...roleColumns2.map((c): RegistryColumn<WorkLine> => ({
      id: c.id,
      header: c.label,
      enableSorting: false,
      cell: ({ row }) => {
        const permission = row.original.permission

        return (
          <Checkbox
            aria-label={`${workLabel(permission)}, ${c.label}`}
            checked={workPermissionAllowed(
              permission,
              c.base,
              rows,
              c.customId,
            )}
            disabled={!canEdit || save.isPending}
            onCheckedChange={(checked) =>
              save.mutate({
                area: `work_${permission}`,
                roles: c.roles,
                level: checked ? 'manage' : 'none',
              })
            }
          />
        )
      },
    })),
  ]

  return (
    <SectionLayout mode="stack">
      <div className="flex flex-col gap-6 px-4 py-5 md:px-6">
        <Section
          className="gap-2"
          title={t('settings.rolesAndPermissions.whatEachRole')}
        >
          <TableBox>
            <RegistryGrid
              label={t('settings.rolesAndPermissions.rolesTable')}
              rows={ROLE_ROWS.map((r) => ({ id: r.key, ...r }))}
              columns={roleColumns}
              getRowId={(r) => r.id}
              selectable={false}
            />
          </TableBox>
        </Section>

        <CustomRolesSection
          workspaceId={workspaceId}
          canEdit={canEdit}
          onChanged={() =>
            queryClient.invalidateQueries({ queryKey: queryKey(workspaceId) })
          }
        />

        <Section
          className="gap-2"
          title={t('settings.rolesAndPermissions.whoOpenEach')}
        >
          <p className="m-0 text-label text-fg-muted">
            {canEdit
              ? t('settings.rolesAndPermissions.chooseWhatEach')
              : t('settings.rolesAndPermissions.onlyWorkspaceAdmin')}
          </p>
          {save.isError ? (
            <Notice tone="bad">{describeAdminError(save.error)}</Notice>
          ) : null}
          <TableBox>
            <RegistryGrid
              label={t('settings.rolesAndPermissions.settingsAccessRole')}
              rows={SETTINGS_AREAS.map((area) => ({ id: area, area }))}
              columns={areaColumns}
              fit={false}
              getRowId={(r) => r.id}
              selectable={false}
            />
          </TableBox>
        </Section>
        <Section
          className="gap-2"
          title={t('settings.rolesAndPermissions.whatPeopleCanDo')}
        >
          <p className="m-0 text-label text-fg-muted">
            {canEdit
              ? t('settings.rolesAndPermissions.workHelp')
              : t('settings.rolesAndPermissions.onlyWorkspaceAdmin')}
          </p>
          <TableBox>
            <RegistryGrid
              label={t('settings.rolesAndPermissions.workAccessRole')}
              rows={WORK_PERMISSIONS.map((permission) => ({
                id: permission,
                permission,
              }))}
              columns={workColumns}
              fit={false}
              getRowId={(r) => r.id}
              selectable={false}
            />
          </TableBox>
        </Section>
      </div>
    </SectionLayout>
  )
}
