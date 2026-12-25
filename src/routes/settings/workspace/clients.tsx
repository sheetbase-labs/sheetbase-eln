import { SettingsAdd } from '#/components/shell/page-create'
import { t } from '#/copy'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { recordOption } from '#/components/record-picker/entity-options'
import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { UseQueryResult } from '@tanstack/react-query'

import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import { Muted, Section, SectionLayout } from '#/components/ui/layout'
import { ObjectLink } from '#/components/ui/object-link'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SettingsDetail } from '#/components/settings/settings-detail'
import { Status } from '#/components/ui/status'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import { WorkspaceAdminRefusal } from './-admin-refusal'
import {
  SettingsBody,
  SettingsHeader,
  CheckRow,
} from '#/components/settings/settings-page'
import { createDataClient } from '#/lib/data-client'
import { formatPortalDay } from '#/lib/client-portal'
import {
  clientSharingKeys,
  createClientOrganisation,
  fetchClientList,
  fetchClientPortalPreview,
  fetchClientShares,
  renameClientOrganisation,
  setClientArchived,
  fetchRecordsByIds,
  fetchShareableRecords,
  isShareableStatus,
  shareRecordWithClient,
  unshareRecordWithClient,
  unsharedRecords,
  validClientName,
} from '#/lib/client-sharing'
import { canManageSettings } from '#/lib/settings-access'
import { SectionHeading } from '#/components/ui/section-heading'

export const Route = createFileRoute('/settings/workspace/clients')({
  component: ClientsSettings,
})

const dataClient = createDataClient()

function errorMessage(error: Error): string {
  return error instanceof Error
    ? error.message
    : t('settings.clients.databaseRefused')
}

function ClientsSettings() {
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''
  const canManage = canManageSettings(context.workspace, 'clients')
  const [picked, setPicked] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const clients = useQuery({
    queryKey: showArchived
      ? clientSharingKeys.clientsAll(workspaceId)
      : clientSharingKeys.clients(workspaceId),
    queryFn: () => fetchClientList(dataClient, workspaceId, showArchived),
    enabled: Boolean(workspaceId) && canManage,
  })

  const list = clients.data ?? []
  const selected = list.find((c) => c.id === picked) ?? null

  if (!canManage) {
    return (
      <WorkspaceAdminRefusal
        workspaceId={workspaceId}
        title={t('settings.clients.clients')}
        reason={t('settings.clients.onlyWorkspaceAdmins')}
        description={t('settings.clients.clientsOrganisationsWhose')}
      />
    )
  }

  return (
    <>
      <SettingsHeader
        title={t('settings.clients.clients')}
        count={clients.isSuccess ? list.length : undefined}
      >
        {t('settings.clients.clientSeesOnly')}
      </SettingsHeader>
      <NewClient workspaceId={workspaceId} onCreated={setPicked} />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <SettingsBody className="min-w-0 flex-1">
          <ClientList
            clients={clients}
            showArchived={showArchived}
            selectedId={selected?.id}
            onPick={setPicked}
          />
          <CheckRow
            checked={showArchived}
            onCheckedChange={(checked) => setShowArchived(checked)}
            className="text-label"
            title={t('settings.clients.showArchived')}
          />
        </SettingsBody>
        <SettingsDetail
          label={selected?.name ?? t('settings.clients.client')}
          onClose={() => setPicked(null)}
        >
          {selected ? (
            <ClientDetail
              key={selected.id}
              workspaceId={workspaceId}
              client={selected}
            />
          ) : null}
        </SettingsDetail>
      </div>
    </>
  )
}

type Client = Awaited<ReturnType<typeof fetchClientList>>[number]

function ClientList({
  clients,
  showArchived,
  selectedId,
  onPick,
}: {
  clients: UseQueryResult<Client[]>
  showArchived: boolean
  selectedId: string | undefined
  onPick: (id: string) => void
}) {
  if (clients.isError)
    return (
      <ListLoadError
        list={t('common.lists.clients')}
        error={clients.error}
        onRetry={() => void clients.refetch()}
        retrying={clients.isFetching}
      />
    )

  if (!clients.data)
    return <LoadingBlock label={t('settings.clients.loadingClients')} />

  if (clients.data.length === 0 && !showArchived)
    return (
      <EmptyState
        icon="user"
        title={t('settings.clients.clientsYet')}
        description={t('settings.clients.addClientOrganisationDescription')}
      />
    )

  return (
    <TableBox>
      <RegistryGrid
        phoneRows
        label={t('settings.clients.clients')}
        rows={clients.data}
        columns={CLIENT_COLUMNS}
        getRowId={(client) => client.id}
        rowSelection={selectedId ? { [selectedId]: true } : {}}
        selectable={false}
        onRowClick={(client) => onPick(client.id)}
      />
    </TableBox>
  )
}

function ClientDetail({
  workspaceId,
  client,
}: {
  workspaceId: string
  client: Client
}) {
  const [previewing, setPreviewing] = useState(false)

  return (
    <SectionLayout mode="nested">
      <div className="flex flex-col gap-5">
        <SectionHeading className="pr-8 max-md:hidden">
          {client.name}
        </SectionHeading>
        <div className="flex flex-wrap items-center gap-2">
          <ClientActions workspaceId={workspaceId} client={client} />
        </div>
        <ClientSharingPanel
          workspaceId={workspaceId}
          client={client}
          previewing={previewing}
          onTogglePreview={() => setPreviewing((v) => !v)}
        />
      </div>
    </SectionLayout>
  )
}

const CLIENT_COLUMNS: RegistryColumn<Client>[] = [
  {
    id: 'code',
    header: t('settings.clients.code'),
    accessorFn: (client) => client.code,
    cell: ({ row }) => <span className="mono">{row.original.code}</span>,
  },
  {
    id: 'name',
    header: t('settings.clients.name'),
    accessorFn: (client) => client.name,
    cell: ({ row }) => (
      <span className="font-medium text-fg">{row.original.name}</span>
    ),
    meta: { grow: true },
  },
  {
    id: 'status',
    header: t('settings.clients.status'),
    accessorFn: (client) =>
      client.archivedAt
        ? t('settings.clients.archivedStatus')
        : t('settings.clients.activeStatus'),
    cell: ({ row }) =>
      row.original.archivedAt ? (
        <Status tone="draft">{t('settings.clients.archivedStatus')}</Status>
      ) : (
        <Status tone="ok">{t('settings.clients.activeStatus')}</Status>
      ),
  },
]

function ClientActions({
  workspaceId,
  client,
}: {
  workspaceId: string
  client: Awaited<ReturnType<typeof fetchClientList>>[number] | null
}) {
  const queryClient = useQueryClient()
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const [serverError, setServerError] = useState<string | null>(null)

  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: ['client-sharing', workspaceId, 'clients'],
    })

  const rename = useMutation({
    mutationFn: () =>
      renameClientOrganisation(dataClient, client?.id ?? '', name),
    onSuccess: () => {
      void refresh()
      toast(t('settings.clients.renamedToast'))
      setRenaming(false)
    },
    onError: (error) => setServerError(errorMessage(error)),
  })

  const archive = useMutation({
    mutationFn: (archived: boolean) =>
      setClientArchived(dataClient, client?.id ?? '', archived),
    onSuccess: (_result, archived) => {
      void refresh()
      toast(
        archived
          ? t('settings.clients.archivedToast')
          : t('settings.clients.restoredToast'),
      )
    },
    onError: (error) =>
      toast.error(t('settings.clients.couldChangeToast'), {
        description: errorMessage(error),
      }),
  })

  if (!client) return null
  const archived = Boolean(client.archivedAt)

  return (
    <>
      <Button
        onClick={() => {
          setName(client.name)
          setServerError(null)
          setRenaming(true)
        }}
      >
        {t('settings.clients.rename')}
      </Button>
      <Button
        disabled={archive.isPending}
        onClick={() => archive.mutate(!archived)}
      >
        {archived
          ? t('settings.clients.restore')
          : t('settings.clients.archive')}
      </Button>
      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="w-[min(480px,calc(100vw-32px))]">
          <DialogHeader title={t('settings.clients.renameTitle')} />
          <DialogBody>
            <Field label={t('settings.clients.name')} required>
              <Input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            {serverError ? <Notice tone="bad">{serverError}</Notice> : null}
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button type="button" />}>
              {t('common.actions.cancel')}
            </DialogClose>
            <Button
              variant="primary"
              disabled={
                rename.isPending ||
                !validClientName(name) ||
                name.trim() === client.name
              }
              onClick={() => rename.mutate()}
            >
              {t('settings.clients.rename')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function ClientSharingPanel({
  workspaceId,
  client,
  previewing,
  onTogglePreview,
}: {
  workspaceId: string
  client: Awaited<ReturnType<typeof fetchClientList>>[number] | null
  previewing: boolean
  onTogglePreview: () => void
}) {
  if (!client) return null

  return (
    <>
      <ClientShares
        key={client.id}
        workspaceId={workspaceId}
        clientId={client.id}
        clientName={client.name}
        previewing={previewing}
        onTogglePreview={onTogglePreview}
      />
      {previewing ? (
        <ClientPreview clientId={client.id} clientName={client.name} />
      ) : null}
    </>
  )
}

function NewClient({
  workspaceId,
  onCreated,
}: {
  workspaceId: string
  onCreated: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [tried, setTried] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const valid = validClientName(name)

  const create = useMutation({
    mutationFn: () =>
      createClientOrganisation(dataClient, { workspaceId, name }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({
        queryKey: clientSharingKeys.clients(workspaceId),
      })
      toast(t('settings.clients.clientAddedToast'), {
        description: t('settings.clients.shareApprovedRecordDescription', {
          code: created.code,
          name: created.name,
        }),
      })
      setOpen(false)
      setName('')
      setTried(false)
      onCreated(created.id)
    },
    onError: (error) => setServerError(errorMessage(error)),
  })

  return (
    <>
      <SettingsAdd
        label={t('settings.clients.newClient')}
        onAdd={() => setOpen(true)}
      />
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)

          if (!next) {
            setName('')
            setTried(false)
            setServerError(null)
          }
        }}
      >
        <DialogContent className="w-[min(480px,calc(100vw-32px))]">
          <DialogHeader
            title={t('settings.clients.newClient')}
            description={t(
              'settings.clients.clientOrganisationGetsDescription',
            )}
          />
          <DialogBody>
            <Field
              label={t('settings.clients.name')}
              required
              error={tried && !valid ? t('settings.clients.enterNameUp') : null}
            >
              <Input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('settings.clients.eGAcmePlaceholder')}
              />
            </Field>
            {serverError ? <Notice tone="bad">{serverError}</Notice> : null}
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button type="button" />}>
              {t('common.actions.cancel')}
            </DialogClose>
            <Button
              variant="primary"
              disabled={create.isPending}
              onClick={() => {
                setTried(true)

                if (!valid) return
                create.mutate()
              }}
            >
              {create.isPending
                ? t('settings.clients.adding')
                : t('settings.clients.addClient')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function ClientShares({
  workspaceId,
  clientId,
  clientName,
  previewing,
  onTogglePreview,
}: {
  workspaceId: string
  clientId: string
  clientName: string
  previewing: boolean
  onTogglePreview: () => void
}) {
  const queryClient = useQueryClient()
  const [recordId, setRecordId] = useState('')

  const shares = useQuery({
    queryKey: clientSharingKeys.shares(clientId),
    queryFn: () => fetchClientShares(dataClient, clientId),
  })

  const shareable = useQuery({
    queryKey: clientSharingKeys.shareable(workspaceId, clientId),
    queryFn: () => fetchShareableRecords(dataClient, workspaceId, clientId),
  })

  const shareList = shares.data ?? []

  const sharedRecords = useQuery({
    queryKey: [
      ...clientSharingKeys.shares(clientId),
      'records',
      shareList.map((s) => s.recordId),
    ],
    queryFn: () =>
      fetchRecordsByIds(
        dataClient,
        shareList.map((s) => s.recordId),
      ),
    enabled: shares.isSuccess && shareList.length > 0,
  })

  const byId = new Map((sharedRecords.data ?? []).map((r) => [r.id, r]))
  const offered = unsharedRecords(shareable.data ?? [], shareList)

  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: clientSharingKeys.shares(clientId),
    })
    void queryClient.invalidateQueries({
      queryKey: clientSharingKeys.preview(clientId),
    })
  }

  const share = useMutation({
    mutationFn: () => shareRecordWithClient(dataClient, { clientId, recordId }),
    onSuccess: () => {
      toast(t('settings.clients.recordSharedToast'), {
        description: t('settings.clients.nowSeeClientDescription', {
          clientName,
        }),
      })
      setRecordId('')
      refresh()
    },
    onError: (error) =>
      toast.error(t('settings.clients.couldShareRecordToast'), {
        description: errorMessage(error),
      }),
  })

  const unshare = useMutation({
    mutationFn: (id: string) =>
      unshareRecordWithClient(dataClient, { clientId, recordId: id }),
    onSuccess: () => {
      toast(t('settings.clients.recordLongerSharedToast'))
      refresh()
    },
    onError: (error) =>
      toast.error(t('settings.clients.couldStopSharingToast'), {
        description: errorMessage(error),
      }),
  })

  return (
    <Section
      title={t('settings.clients.shared', { clientName })}
      count={shares.isSuccess ? shareList.length : undefined}
      action={
        <Button size="sm" onClick={onTogglePreview}>
          {previewing
            ? t('settings.clients.closePreview')
            : t('settings.clients.previewClient')}
        </Button>
      }
    >
      <div className="flex flex-wrap items-end gap-x-2 gap-y-3">
        <Field
          label={t('settings.clients.shareApprovedRecord')}
          className="w-80 max-md:min-w-0 max-md:flex-1"
        >
          <PickerSelect
            noun="record"
            value={recordId}
            onChange={(id) => setRecordId(id)}
            disabled={shareable.isLoading}
            placeholder={
              offered.length === 0
                ? 'No approved records left to share'
                : 'Choose a record'
            }
            options={offered.map((r) => recordOption(r))}
          />
        </Field>
        <Button
          variant="primary"
          disabled={!recordId || share.isPending}
          onClick={() => share.mutate()}
        >
          {share.isPending ? t('settings.clients.sharing') : 'Share'}
        </Button>
      </div>
      {shareable.isError ? (
        <ListLoadError
          list={t('common.lists.records')}
          error={shareable.error}
          onRetry={() => void shareable.refetch()}
          retrying={shareable.isFetching}
          inline
        />
      ) : null}
      {shares.isError ? (
        <ListLoadError
          list={t('common.lists.records')}
          error={shares.error}
          onRetry={() => void shares.refetch()}
          retrying={shares.isFetching}
          inline
        />
      ) : shareList.length === 0 && shares.isSuccess ? (
        <Muted>{t('settings.clients.nothingSharedOne')}</Muted>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-md border border-border p-0">
          {shareList.map((s) => {
            const record = byId.get(s.recordId)

            return (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-label"
              >
                <ObjectLink
                  kind="record"
                  id={s.recordId}
                  identifier={record?.identifier ?? null}
                />
                <span className="min-w-0 flex-1 truncate">
                  {record?.title ?? ''}
                </span>
                {record && !isShareableStatus(record.kind, record.status) ? (
                  <Status tone="warn">
                    {t('settings.clients.approvedNow')}
                  </Status>
                ) : null}
                <Muted>
                  {t('settings.clients.shared2')}
                  {formatPortalDay(s.sharedAt)}
                </Muted>
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={unshare.isPending}
                  onClick={() => unshare.mutate(s.recordId)}
                >
                  {t('settings.clients.stopSharing')}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

function ClientPreview({
  clientId,
  clientName,
}: {
  clientId: string
  clientName: string
}) {
  const preview = useQuery({
    queryKey: clientSharingKeys.preview(clientId),
    queryFn: () => fetchClientPortalPreview(dataClient, clientId),
  })

  const projects = preview.data?.projects ?? []
  const records = preview.data?.records ?? []

  return (
    <Section title={t('settings.clients.previewWhatSees', { clientName })}>
      <Notice tone="info">
        {t('settings.clients.listGetsClient', { clientName })}
      </Notice>
      {preview.isError ? (
        <ListLoadError
          list={t('common.lists.sharedProjects')}
          error={preview.error}
          onRetry={() => void preview.refetch()}
          retrying={preview.isFetching}
          inline
        />
      ) : preview.isLoading ? (
        <LoadingBlock label={t('settings.clients.loadingPreview')} />
      ) : (
        <div
          className="flex flex-col gap-4"
          aria-label={t('settings.clients.clientPortalPreviewAria')}
        >
          <div className="flex flex-col gap-1.5">
            <SectionHeading as="h3" level="small">
              {t('settings.clients.projects')}
            </SectionHeading>
            {projects.length === 0 ? (
              <Muted>{t('settings.clients.projectSharesAutomatically')}</Muted>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-md border border-border p-0">
                {projects.map((p) => (
                  <li
                    key={p.projectId}
                    className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-label"
                  >
                    <ObjectLink
                      kind="project"
                      id={p.projectId}
                      identifier={p.displayId}
                    />
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    <Muted>{p.status}</Muted>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <SectionHeading as="h3" level="small">
              {t('settings.clients.approvedRecords')}
            </SectionHeading>
            {records.length === 0 ? (
              <Muted>{t('settings.clients.clientWouldSee')}</Muted>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-md border border-border p-0">
                {records.map((r) => (
                  <li
                    key={r.recordId}
                    className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-label"
                  >
                    <ObjectLink
                      kind="record"
                      id={r.recordId}
                      identifier={r.identifier}
                    />
                    <span className="min-w-0 flex-1 truncate">{r.title}</span>
                    <Muted>
                      {r.approvedAt
                        ? `Approved ${formatPortalDay(r.approvedAt)}${r.approvedByName ? ` by ${r.approvedByName}` : ''}`
                        : 'Approved'}
                    </Muted>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Section>
  )
}
