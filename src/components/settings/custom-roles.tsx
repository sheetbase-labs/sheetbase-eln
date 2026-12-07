import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { Button } from '#/components/ui/button'
import { ConfirmPrompt } from '#/components/ui/confirm-prompt'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { TableBox } from '#/components/ui/table'
import {
  CUSTOM_ROLE_BASES,
  createCustomRole,
  customRoleQueryKeys,
  deleteCustomRole,
  fetchCustomRoles,
  updateCustomRole,
} from '#/lib/custom-roles'
import type { CustomRole, CustomRoleBase } from '#/lib/custom-roles'
import { createDataClient } from '#/lib/data-client'
import { describeAdminError } from '#/lib/workspace-admin'
import { t } from '#/copy'

const client = createDataClient()

const BASE_LABELS: Record<CustomRoleBase, string> = {
  admin: t('settings.customRoles.base_admin'),
  steward: t('settings.customRoles.base_steward'),
  member: t('settings.customRoles.base_member'),
  scientist: t('settings.customRoles.base_scientist'),
  analyst: t('settings.customRoles.base_analyst'),
  reviewer: t('settings.customRoles.base_reviewer'),
  viewer: t('settings.customRoles.base_viewer'),
}

const baseLabel = (base: string) =>
  BASE_LABELS[CUSTOM_ROLE_BASES.find((b) => b === base) ?? 'scientist']

type Dialogs =
  | { kind: 'create' }
  | { kind: 'edit'; role: CustomRole }
  | { kind: 'delete'; role: CustomRole }

export function CustomRolesSection({
  workspaceId,
  canEdit,
  onChanged,
}: {
  workspaceId: string
  canEdit: boolean
  onChanged: () => void
}) {
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<Dialogs | null>(null)

  const roles = useQuery({
    queryKey: customRoleQueryKeys.list(workspaceId),
    enabled: Boolean(workspaceId),
    queryFn: () => fetchCustomRoles(client),
  })

  const done = async (message: string) => {
    setDialog(null)
    toast(message)
    await queryClient.invalidateQueries({
      queryKey: customRoleQueryKeys.list(workspaceId),
    })
    onChanged()
  }

  const fail = (error: Error) =>
    toast.error(t('settings.customRoles.couldNot'), {
      description: describeAdminError(error),
    })

  const create = useMutation({
    mutationFn: (input: {
      name: string
      baseRole: CustomRoleBase
      description: string
    }) => createCustomRole(client, input),
    onSuccess: () => done(t('settings.customRoles.created')),
    onError: fail,
  })

  const update = useMutation({
    mutationFn: (input: { id: string; name: string; description: string }) =>
      updateCustomRole(client, input),
    onSuccess: () => done(t('settings.customRoles.saved')),
    onError: fail,
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteCustomRole(client, id),
    onSuccess: () => done(t('settings.customRoles.deleted')),
    onError: fail,
  })

  const actionColumns: RegistryColumn<CustomRole>[] = canEdit
    ? [
        {
          id: 'actions',
          header: '',
          size: 180,
          enableSorting: false,
          cell: ({ row }) => (
            <span className="flex gap-1">
              <Button
                size="sm"
                variant="quiet"
                onClick={() => setDialog({ kind: 'edit', role: row.original })}
              >
                {t('settings.customRoles.edit')}
              </Button>
              <Button
                size="sm"
                variant="quiet"
                aria-label={t('settings.customRoles.deleteNamed', {
                  name: row.original.name,
                })}
                onClick={() =>
                  setDialog({ kind: 'delete', role: row.original })
                }
              >
                {t('settings.customRoles.delete')}
              </Button>
            </span>
          ),
        },
      ]
    : []

  const columns: RegistryColumn<CustomRole>[] = [
    {
      id: 'name',
      header: t('settings.customRoles.name'),
      size: 200,
      accessorFn: (r) => r.name,
      cell: ({ row }) => (
        <span className="font-medium text-fg">{row.original.name}</span>
      ),
    },
    {
      id: 'base',
      header: t('settings.customRoles.startsFrom'),
      size: 180,
      accessorFn: (r) => baseLabel(r.base_role),
    },
    {
      id: 'description',
      header: t('settings.customRoles.description'),
      accessorFn: (r) => r.description ?? '',
      cell: ({ row }) => (
        <span className="block truncate text-fg-muted">
          {row.original.description}
        </span>
      ),
    },
    ...actionColumns,
  ]

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-section">{t('settings.customRoles.title')}</h2>
        {canEdit ? (
          <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
            {t('settings.customRoles.new')}
          </Button>
        ) : null}
      </div>
      <p className="m-0 text-label text-fg-muted">
        {t('settings.customRoles.help')}
      </p>
      <TableBox>
        <RegistryGrid
          label={t('settings.customRoles.tableLabel')}
          rows={roles.data ?? []}
          columns={columns}
          getRowId={(r) => r.id}
          selectable={false}
          empty={t('settings.customRoles.none')}
        />
      </TableBox>
      {dialog?.kind === 'create' ? (
        <RoleForm
          title={t('settings.customRoles.new')}
          submitLabel={t('settings.customRoles.create')}
          busy={create.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            create.mutate({
              name: input.name,
              baseRole: input.baseRole,
              description: input.description,
            })
          }
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <RoleForm
          title={t('settings.customRoles.editNamed', {
            name: dialog.role.name,
          })}
          submitLabel={t('settings.customRoles.save')}
          existing={dialog.role}
          busy={update.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            update.mutate({
              id: dialog.role.id,
              name: input.name,
              description: input.description,
            })
          }
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <ConfirmPrompt
          message={t('settings.customRoles.deleteConfirm', {
            name: dialog.role.name,
          })}
          confirmLabel={t('settings.customRoles.delete')}
          variant="danger-fill"
          onClose={() => setDialog(null)}
          onConfirm={() => remove.mutate(dialog.role.id)}
        />
      ) : null}
    </section>
  )
}

function RoleForm({
  title,
  submitLabel,
  existing,
  busy,
  onClose,
  onSubmit,
}: {
  title: string
  submitLabel: string
  existing?: CustomRole
  busy: boolean
  onClose: () => void
  onSubmit: (input: {
    name: string
    baseRole: CustomRoleBase
    description: string
  }) => void
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')

  const [baseRole, setBaseRole] = useState<CustomRoleBase>(
    () =>
      CUSTOM_ROLE_BASES.find((b) => b === existing?.base_role) ?? 'scientist',
  )

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader title={title} />
        <DialogBody>
          <Field label={t('settings.customRoles.name')} required>
            <Input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label={t('settings.customRoles.startsFrom')}>
            <Select
              value={baseRole}
              disabled={Boolean(existing)}
              onChange={(e) => {
                const picked = CUSTOM_ROLE_BASES.find(
                  (b) => b === e.target.value,
                )

                if (picked) setBaseRole(picked)
              }}
            >
              {CUSTOM_ROLE_BASES.map((b) => (
                <option key={b} value={b}>
                  {baseLabel(b)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('settings.customRoles.description')}>
            <Input
              value={description}
              maxLength={400}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !name.trim()}
            onClick={() =>
              onSubmit({ name: name.trim(), baseRole, description })
            }
          >
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
