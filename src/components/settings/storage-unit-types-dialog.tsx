import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { IconButton } from '#/components/ui/icon-button'
import { Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import type { DataClient } from '#/lib/data-client'
import {
  storageUnitTypeKeys,
  unitTypeKeyFromLabel,
} from '#/lib/storage-locations'
import type { UnitTypeOption } from '#/lib/storage-locations'
import { t } from '#/copy'

function TypeRow({
  option,
  busy,
  onRename,
  onDelete,
}: {
  option: UnitTypeOption
  busy: boolean
  onRename: (label: string) => void
  onDelete: () => void
}) {
  const [label, setLabel] = useState(option.label)

  function commit() {
    const next = label.trim()

    if (!next) setLabel(option.label)
    else if (next !== option.label) onRename(next)
  }

  return (
    <li className="flex items-center gap-1">
      <Input
        className="h-8 min-w-0 flex-1"
        value={label}
        aria-label={t('settings.storageUnitTypes.nameOf', {
          label: option.label,
        })}
        disabled={busy}
        onChange={(event) => setLabel(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
      <IconButton
        icon="trash"
        label={t('settings.storageUnitTypes.delete', { label: option.label })}
        disabled={busy}
        onClick={onDelete}
      />
    </li>
  )
}

function StorageUnitTypesDialog({
  workspaceId,
  client,
  options,
  onClose,
}: {
  workspaceId: string
  client: DataClient
  options: readonly UnitTypeOption[]
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [newLabel, setNewLabel] = useState('')
  const custom = options.filter((option) => option.id !== null)

  const change = useMutation({
    mutationFn: async (work: () => Promise<void>) => work(),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: storageUnitTypeKeys.all(workspaceId),
      }),
  })

  function add() {
    const label = newLabel.trim()

    if (!label) return

    const key = unitTypeKeyFromLabel(
      label,
      new Set(options.map((option) => option.key)),
    )

    change.mutate(async () => {
      await client.rpc('create_storage_unit_type', {
        p_key: key,
        p_label: label,
      })
      setNewLabel('')
    })
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('settings.storageUnitTypes.title')}
          description={t('settings.storageUnitTypes.description')}
        />
        <DialogBody>
          <div className="flex flex-col gap-3">
            <Muted>
              {t('settings.storageUnitTypes.builtIn', {
                labels: options
                  .filter((option) => option.id === null)
                  .map((option) => option.label)
                  .join(', '),
              })}
            </Muted>
            {custom.length ? (
              <ul
                aria-label={t('settings.storageUnitTypes.list')}
                className="m-0 flex list-none flex-col gap-1 p-0"
              >
                {custom.map((option) => (
                  <TypeRow
                    key={`${option.id}:${option.label}`}
                    option={option}
                    busy={change.isPending}
                    onRename={(label) =>
                      change.mutate(async () => {
                        await client.rpc('rename_storage_unit_type', {
                          p_type_id: option.id,
                          p_label: label,
                        })
                      })
                    }
                    onDelete={() =>
                      change.mutate(async () => {
                        await client.rpc('delete_storage_unit_type', {
                          p_type_id: option.id,
                        })
                      })
                    }
                  />
                ))}
              </ul>
            ) : (
              <Muted>{t('settings.storageUnitTypes.none')}</Muted>
            )}
            <form
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault()
                add()
              }}
            >
              <Input
                className="h-8 min-w-0 flex-1"
                value={newLabel}
                placeholder={t('settings.storageUnitTypes.newPlaceholder')}
                aria-label={t('settings.storageUnitTypes.newLabel')}
                disabled={change.isPending}
                onChange={(event) => setNewLabel(event.target.value)}
              />
              <Button
                type="submit"
                size="sm"
                disabled={change.isPending || newLabel.trim() === ''}
              >
                {t('settings.storageUnitTypes.add')}
              </Button>
            </form>
            {change.isError ? (
              <p role="alert" className="m-0 text-label text-danger-text">
                {change.error instanceof Error
                  ? change.error.message
                  : t('settings.storageUnitTypes.failed')}
              </p>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.done')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ManageUnitTypes({
  workspaceId,
  client,
  options,
}: {
  workspaceId: string
  client: DataClient
  options: readonly UnitTypeOption[]
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button icon="settings" onClick={() => setOpen(true)}>
        {t('settings.storageLocationsPanel.unitTypes')}
      </Button>
      {open ? (
        <StorageUnitTypesDialog
          workspaceId={workspaceId}
          client={client}
          options={options}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
