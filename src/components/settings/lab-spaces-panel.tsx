import { useState } from 'react'
import { useInstantSetting } from '#/components/settings/use-instant-setting'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Icon } from '#/components/icons'
import { Field, Input } from '#/components/ui/input'
import { Section } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { Status } from '#/components/ui/status'
import { TableBox } from '#/components/ui/table'
import { t } from '#/copy'
import {
  createCalendarResource,
  fetchCalendarResources,
  setCalendarResourceArchived,
  updateCalendarResource,
} from '#/lib/calendar'
import type { CalendarResource } from '#/lib/calendar'
import { notebookDataClient } from '#/lib/notebook-data'

type Kind = 'room' | 'equipment'

const spacesKey = (workspaceId: string) => ['calendar-resources', workspaceId]

/** Rooms, hoods and benches: the shared places that aren't instruments. */
export function LabSpacesPanel({
  workspaceId,
  canManage,
}: {
  workspaceId: string
  canManage: boolean
}) {
  const [editing, setEditing] = useState<CalendarResource | 'new' | null>(null)

  const resources = useQuery({
    queryKey: spacesKey(workspaceId),
    queryFn: () => fetchCalendarResources(notebookDataClient, workspaceId),
    enabled: workspaceId !== '',
  })

  const rows = (resources.data ?? []).filter(
    (r) => r.resourceType !== 'instrument',
  )

  const archive = useInstantSetting<
    CalendarResource[],
    CalendarResource,
    CalendarResource
  >({
    queryKey: spacesKey(workspaceId),
    apply: (all, row) =>
      all.map((r) =>
        r.id === row.id
          ? { ...r, status: row.status === 'active' ? 'inactive' : 'active' }
          : r,
      ),
    save: (row) =>
      setCalendarResourceArchived(
        notebookDataClient,
        row.id,
        row.status === 'active',
      ),
    invalidates: () => [['schedule']],
    onSaved: (row) =>
      toast.success(
        t(
          row.status === 'active'
            ? 'settings.instruments.spaces.restoredToast'
            : 'settings.instruments.spaces.archivedToast',
          { name: row.name },
        ),
      ),
    describeError: (e) =>
      e.message || t('settings.instruments.spaces.couldNotSave'),
  })

  const columns: RegistryColumn<CalendarResource>[] = [
    {
      id: 'name',
      header: t('settings.instruments.spaces.name'),
      cell: ({ row }) => row.original.name,
    },
    {
      id: 'code',
      header: t('settings.instruments.spaces.code'),
      cell: ({ row }) => row.original.code,
    },
    {
      id: 'kind',
      header: t('settings.instruments.spaces.kind'),
      cell: ({ row }) =>
        row.original.resourceType === 'room'
          ? t('settings.instruments.spaces.room')
          : t('settings.instruments.spaces.equipment'),
    },
    {
      id: 'place',
      header: t('settings.instruments.spaces.place'),
      cell: ({ row }) => row.original.location ?? '',
    },
    {
      id: 'status',
      header: t('settings.instruments.spaces.status'),
      cell: ({ row }) =>
        row.original.status === 'active' ? (
          <Status tone="ok">{t('settings.instruments.spaces.active')}</Status>
        ) : (
          <Status tone="draft">
            {t('settings.instruments.spaces.archived')}
          </Status>
        ),
    },
  ]

  if (canManage)
    columns.push({
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                variant="quiet"
                aria-label={row.original.name}
              />
            }
          >
            <Icon name="more" size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setEditing(row.original)}>
              {t('settings.instruments.spaces.edit')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => archive.run(row.original)}>
              {row.original.status === 'active'
                ? t('settings.instruments.spaces.archive')
                : t('settings.instruments.spaces.restore')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    })

  return (
    <Section
      title={t('settings.instruments.spaces.title')}
      description={t('settings.instruments.spaces.description')}
      action={
        canManage ? (
          <Button size="sm" onClick={() => setEditing('new')}>
            {t('settings.instruments.spaces.add')}
          </Button>
        ) : undefined
      }
    >
      {resources.isError ? (
        <ListLoadError
          list={t('common.lists.spaces')}
          error={resources.error}
          onRetry={() => void resources.refetch()}
          retrying={resources.isFetching}
          inline
        />
      ) : (
        <TableBox>
          <RegistryGrid
            label={t('settings.instruments.spaces.title')}
            rows={rows}
            columns={columns}
            getRowId={(r) => r.id}
            selectable={false}
            isLoading={resources.isPending}
            empty={<span>{t('settings.instruments.spaces.empty')}</span>}
          />
        </TableBox>
      )}
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent className="w-[min(480px,calc(100vw-32px))]">
          <DialogHeader
            title={
              editing && editing !== 'new'
                ? t('settings.instruments.spaces.editTitle', {
                    name: editing.name,
                  })
                : t('settings.instruments.spaces.addTitle')
            }
          />
          {editing ? (
            <SpaceForm
              workspaceId={workspaceId}
              resource={editing === 'new' ? null : editing}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Section>
  )
}

function SpaceForm({
  workspaceId,
  resource,
  onDone,
}: {
  workspaceId: string
  resource: CalendarResource | null
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(resource?.name ?? '')
  const [code, setCode] = useState(resource?.code ?? '')

  const [kind, setKind] = useState<Kind>(
    resource?.resourceType === 'room' ? 'room' : 'equipment',
  )

  const [place, setPlace] = useState(resource?.location ?? '')
  const [tried, setTried] = useState(false)

  const nameError = name.trim()
    ? null
    : t('settings.instruments.spaces.nameRequired')

  const codeError = code.trim()
    ? null
    : t('settings.instruments.spaces.codeRequired')

  const save = useMutation({
    mutationFn: () =>
      resource
        ? updateCalendarResource(notebookDataClient, {
            resourceId: resource.id,
            name,
            code,
            resourceType: kind,
            location: place,
            capacity: resource.capacity,
          })
        : createCalendarResource(notebookDataClient, {
            workspaceId,
            name,
            code,
            resourceType: kind,
            location: place.trim() || null,
          }),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: spacesKey(workspaceId) })
      void queryClient.invalidateQueries({ queryKey: ['schedule'] })
      toast.success(
        t(
          resource
            ? 'settings.instruments.spaces.saved'
            : 'settings.instruments.spaces.added',
          { name: row.name },
        ),
      )
      onDone()
    },
    onError: (e: Error) =>
      toast.error(
        /code|unique|duplicate/i.test(e.message)
          ? t('settings.instruments.spaces.codeTaken')
          : e.message || t('settings.instruments.spaces.couldNotSave'),
      ),
  })

  function submit() {
    setTried(true)

    if (nameError || codeError || save.isPending) return
    save.mutate()
  }

  return (
    <>
      <DialogBody>
        <form
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Field
            label={t('settings.instruments.spaces.name')}
            error={tried ? nameError : null}
            required
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field
            label={t('settings.instruments.spaces.code')}
            error={tried ? codeError : null}
            required
          >
            <Input value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label={t('settings.instruments.spaces.kind')}>
            <Select
              value={kind}
              onChange={(e) =>
                setKind(e.target.value === 'room' ? 'room' : 'equipment')
              }
            >
              <option value="room">
                {t('settings.instruments.spaces.room')}
              </option>
              <option value="equipment">
                {t('settings.instruments.spaces.equipment')}
              </option>
            </Select>
          </Field>
          <Field label={t('settings.instruments.spaces.place')}>
            <Input value={place} onChange={(e) => setPlace(e.target.value)} />
          </Field>
        </form>
      </DialogBody>
      <DialogFooter>
        <DialogClose render={<Button variant="quiet" />}>
          {t('common.actions.cancel')}
        </DialogClose>
        <Button onClick={submit} disabled={save.isPending}>
          {resource
            ? t('settings.instruments.spaces.save')
            : t('settings.instruments.spaces.create')}
        </Button>
      </DialogFooter>
    </>
  )
}
