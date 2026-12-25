import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { UnlessFailed } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { CodeBlock } from '#/components/ui/code-block'
import { ConfirmRemoveDialog } from '#/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Muted, Section } from '#/components/ui/layout'
import { Secret } from '#/components/ui/secret'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import { Tabs } from '#/components/ui/tabs'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { TableBox } from '#/components/ui/table'
import { CheckRow } from '#/components/settings/settings-page'
import { toast } from '#/components/ui/sonner'
import { createDataClient } from '#/lib/data-client'
import { formatDate } from '#/lib/format-date'
import { getSqlConnectionFn, sqlConnectionQueryKey } from '#/lib/sql-access'
import {
  createLakeLogin,
  fetchLakeLogins,
  fetchLakeSettings,
  fetchLakeTables,
  lakeSnippets,
  openDataKeys,
  requestLakeRefresh,
  revokeLakeLogin,
  setLakeSettings,
  describeOpenDataError,
} from '#/lib/open-data/client'
import type {
  LakeLogin,
  LakeLoginSecret,
  LakeTable,
} from '#/lib/open-data/client'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'
import { toneOf } from '#/lib/status-tone'

const dataClient = createDataClient()

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`

  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`

  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`

  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

const KIND_LABEL: Record<LakeTable['source_kind'], string> = {
  model_view: t('openData.tables.kindModel'),
  dataset: t('openData.tables.kindDataset'),
  dataset_live: t('openData.tables.kindDatasetLive'),
}

const tableStatus = (s: LakeTable['status']) =>
  s === 'ready'
    ? t('openData.tables.statusReady')
    : s === 'failed'
      ? t('openData.tables.statusFailed')
      : t('openData.tables.statusPending')

export function OpenTablesSection({
  workspaceId,
  canManage,
  dataAccess,
}: {
  workspaceId: string
  canManage: boolean
  dataAccess: boolean
}) {
  const queryClient = useQueryClient()

  const settings = useQuery({
    queryKey: openDataKeys.lake(workspaceId),
    queryFn: () => fetchLakeSettings(dataClient, workspaceId),
    refetchInterval: (q) => (q.state.data?.enabled ? 15_000 : false),
  })

  const tables = useQuery({
    queryKey: openDataKeys.lakeTables(workspaceId),
    queryFn: () => fetchLakeTables(dataClient),
    enabled: settings.data?.enabled === true,
    refetchInterval: 15_000,
  })

  const refreshAll = () => {
    void queryClient.invalidateQueries({
      queryKey: openDataKeys.lake(workspaceId),
    })
    void queryClient.invalidateQueries({
      queryKey: openDataKeys.lakeTables(workspaceId),
    })
  }

  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      setLakeSettings(dataClient, workspaceId, enabled),
    onSuccess: () => {
      toast(t('openData.tables.saved'))
      refreshAll()
    },
    onError: (e) =>
      toast(`${t('openData.tables.failed')}: ${describeOpenDataError(e)}`),
  })

  const refresh = useMutation({
    mutationFn: () => requestLakeRefresh(dataClient, workspaceId),
    onSuccess: () => {
      toast(t('openData.tables.refreshQueued'))
      refreshAll()
    },
    onError: (e) =>
      toast(`${t('openData.tables.failed')}: ${describeOpenDataError(e)}`),
  })

  const enabled = settings.data?.enabled === true
  const rows = tables.data ?? []
  const editable = canManage && dataAccess

  return (
    <Section
      title={t('openData.tables.title')}
      count={enabled ? rows.length : undefined}
      action={
        enabled && editable ? (
          <Button
            size="sm"
            icon="refresh"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate()}
          >
            {t('openData.tables.refresh')}
          </Button>
        ) : null
      }
    >
      <UnlessFailed query={settings} list={t('common.lists.settings')} inline>
        <CheckRow
          title={t('openData.tables.enable')}
          body={t('openData.tables.enableHint')}
          checked={enabled}
          disabled={!editable || settings.isPending || toggle.isPending}
          onCheckedChange={(v) => toggle.mutate(v)}
        />
        {!editable ? (
          <Muted>{t('openData.tables.needsDataAccess')}</Muted>
        ) : null}
        {enabled && settings.data?.lastError ? (
          <Notice tone="bad">{settings.data.lastError}</Notice>
        ) : null}
        {enabled ? (
          <LakeTables
            workspaceId={workspaceId}
            lastRunAt={settings.data?.lastRunAt ?? null}
            canIssueLogins={settings.data?.canIssueLogins === true}
            rows={rows}
            dataAccess={dataAccess}
            isPending={tables.isPending}
          />
        ) : settings.data ? (
          <Muted>{t('openData.tables.off')}</Muted>
        ) : null}
      </UnlessFailed>
    </Section>
  )
}

function LakeTables({
  workspaceId,
  lastRunAt,
  canIssueLogins,
  rows,
  dataAccess,
  isPending,
}: {
  workspaceId: string
  lastRunAt: string | null
  canIssueLogins: boolean
  rows: readonly LakeTable[]
  dataAccess: boolean
  isPending: boolean
}) {
  const ready = rows.some((row) => row.status === 'ready')

  return (
    <>
      <Muted>
        {t('openData.tables.lastRun')}:{' '}
        {lastRunAt ? formatDate(lastRunAt) : t('openData.tables.never')}
      </Muted>
      <LakeTableGrid
        rows={rows}
        dataAccess={dataAccess}
        isPending={isPending}
      />
      {dataAccess ? (
        <LakeLogins
          workspaceId={workspaceId}
          canIssue={canIssueLogins && ready}
          hasTables={ready}
          firstTable={
            rows.find((row) => row.status === 'ready')?.table_name ?? null
          }
        />
      ) : null}
    </>
  )
}

function LakeTableGrid({
  rows,
  dataAccess,
  isPending,
}: {
  rows: readonly LakeTable[]
  dataAccess: boolean
  isPending: boolean
}) {
  const columns = useMemo<RegistryColumn<LakeTable>[]>(
    () => [
      {
        id: 'table',
        header: t('openData.tables.columns.table'),
        accessorFn: (row) => (dataAccess ? row.table_name : row.source_label),
        enableHiding: false,
        cell: ({ row }) =>
          dataAccess ? (
            <code>{row.original.table_name}</code>
          ) : (
            row.original.source_label
          ),
      },
      {
        id: 'from',
        header: t('openData.tables.columns.from'),
        accessorFn: (row) => row.source_label,
        cell: ({ row }) => (
          <span title={row.original.source_label}>
            {KIND_LABEL[row.original.source_kind]}
            {' · '}
            {row.original.source_label}
          </span>
        ),
      },
      {
        id: 'rows',
        header: t('openData.tables.columns.rows'),
        accessorFn: (row) => row.row_count,
        meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
        cell: ({ row }) => (
          <span className="num">{row.original.row_count.toLocaleString()}</span>
        ),
      },
      {
        id: 'size',
        header: t('openData.tables.columns.size'),
        accessorFn: (row) => row.byte_size,
        meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
        cell: ({ row }) => (
          <span className="num">{formatBytes(row.original.byte_size)}</span>
        ),
      },
      {
        id: 'updated',
        header: t('openData.tables.columns.updated'),
        accessorFn: (row) => row.last_snapshot_at ?? '',
        cell: ({ row }) =>
          row.original.last_snapshot_at
            ? formatDate(row.original.last_snapshot_at)
            : '—',
      },
      {
        id: 'status',
        header: t('openData.tables.columns.status'),
        accessorFn: (row) => row.status,
        cell: ({ row }) => (
          <span title={row.original.last_error ?? undefined}>
            <Status tone={toneOf(row.original.status)}>
              {tableStatus(row.original.status)}
            </Status>
          </span>
        ),
      },
    ],
    [dataAccess],
  )

  return (
    <TableBox>
      {!isPending && rows.length === 0 ? (
        <p role="status" className="px-3 py-6 text-center text-fg-muted">
          {t('openData.tables.empty')}
        </p>
      ) : (
        <RegistryGrid
          label={t('openData.tables.title')}
          rows={[...rows]}
          columns={columns}
          getRowId={(row) => row.id}
          selectable={false}
          isLoading={isPending}
        />
      )}
    </TableBox>
  )
}

function LakeLoginTable({
  rows,
  onRevoke,
}: {
  rows: readonly LakeLogin[]
  onRevoke: (login: LakeLogin) => void
}) {
  const columns = useMemo<RegistryColumn<LakeLogin>[]>(
    () => [
      {
        id: 'name',
        header: t('openData.logins.name'),
        accessorFn: (row) => row.name,
        enableHiding: false,
        cell: ({ row }) => (
          <span title={row.original.username}>
            {row.original.name}{' '}
            <Status tone={row.original.status === 'active' ? 'ok' : 'warn'}>
              {LOGIN_LABEL[row.original.status]}
            </Status>
          </span>
        ),
      },
      {
        id: 'created',
        header: t('openData.logins.created'),
        accessorFn: (row) => row.created_at,
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        id: 'expires',
        header: t('openData.logins.expires'),
        accessorFn: (row) => row.expires_at ?? '',
        cell: ({ row }) =>
          row.original.expires_at
            ? formatDate(row.original.expires_at)
            : t('openData.logins.never'),
      },
      {
        id: 'lastUsed',
        header: t('openData.logins.lastUsed'),
        accessorFn: (row) => row.last_used_at ?? '',
        cell: ({ row }) =>
          row.original.last_used_at
            ? formatDate(row.original.last_used_at)
            : '—',
      },
      {
        id: 'revoke',
        header: () => (
          <span className="sr-only">{t('openData.logins.revoke')}</span>
        ),
        enableSorting: false,
        enableHiding: false,
        meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
        cell: ({ row }) => (
          <Button
            size="sm"
            variant="quiet"
            onClick={() => onRevoke(row.original)}
          >
            {t('openData.logins.revoke')}
          </Button>
        ),
      },
    ],
    [onRevoke],
  )

  if (rows.length === 0) return null

  return (
    <TableBox>
      <RegistryGrid
        label={t('openData.logins.title')}
        rows={[...rows]}
        columns={columns}
        getRowId={(row) => row.id}
        selectable={false}
      />
    </TableBox>
  )
}

function CreateLoginDialog({
  open,
  onOpenChange,
  workspaceId,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
  onCreated: (secret: LakeLoginSecret & { name: string }) => void
}) {
  const [name, setName] = useState('')
  const [expiry, setExpiry] = useState('90')

  const create = useMutation({
    mutationFn: () =>
      createLakeLogin(dataClient, workspaceId, {
        name: name.trim(),
        expiresAt: expiry
          ? new Date(Date.now() + Number(expiry) * 86_400_000).toISOString()
          : null,
      }),
    onSuccess: (secret) => {
      onCreated({ ...secret, name: name.trim() })
      setName('')
      onOpenChange(false)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          onSubmit={(event) => {
            event.preventDefault()

            if (name.trim()) create.mutate()
          }}
        >
          <DialogHeader title={t('openData.logins.create')} />
          {create.error ? (
            <Notice tone="bad">{describeOpenDataError(create.error)}</Notice>
          ) : null}
          <DialogBody>
            <Field label={t('openData.logins.name')} required>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('openData.logins.namePlaceholder')}
                required
                autoFocus
              />
            </Field>
            <Field label={t('openData.logins.expires')}>
              <Select
                aria-label={t('openData.logins.expires')}
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
              >
                {EXPIRY.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button type="button" />}>
              {t('common.actions.cancel')}
            </DialogClose>
            <Button
              type="submit"
              variant="primary"
              disabled={!name.trim() || create.isPending}
            >
              {t('openData.logins.createLogin')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const EXPIRY = [
  { value: '30', label: t('openData.logins.n30') },
  { value: '90', label: t('openData.logins.n90') },
  { value: '365', label: t('openData.logins.year') },
  { value: '', label: t('openData.logins.never') },
] as const

const SNIPPET_ENGINES = [
  'duckdb',
  'polars',
  'spark',
  'iceberg',
  'phlo',
] as const

type SnippetEngine = (typeof SNIPPET_ENGINES)[number]

function isSnippetEngine(value: string): value is SnippetEngine {
  return SNIPPET_ENGINES.some((engine) => engine === value)
}

function ConnectSnippets({
  snippets,
  engine,
  onEngine,
  firstTable,
}: {
  snippets: Record<SnippetEngine, string> | null
  engine: SnippetEngine
  onEngine: (engine: SnippetEngine) => void
  firstTable: string | null
}) {
  if (!snippets) return null

  return (
    <div className="flex flex-col gap-2">
      <SectionHeading as="h3" level="small">
        {t('openData.logins.connect')}
      </SectionHeading>
      <Tabs
        mode="state"
        variant="segment"
        label={t('openData.logins.connect')}
        value={engine}
        onValueChange={(value) => {
          if (isSnippetEngine(value)) onEngine(value)
        }}
        items={[
          { key: 'duckdb', label: t('openData.logins.engines.duckdb') },

          { key: 'polars', label: t('openData.logins.engines.polars') },

          { key: 'spark', label: t('openData.logins.engines.spark') },

          { key: 'iceberg', label: t('openData.logins.engines.iceberg') },

          { key: 'phlo', label: t('openData.logins.engines.phlo') },
        ]}
      />
      <CodeBlock
        label={t('openData.logins.connect')}
        language={engine === 'duckdb' ? 'sql' : 'python'}
        code={snippets[engine].replaceAll('<table>', firstTable ?? '<table>')}
        maxHeight="lg"
      />
    </div>
  )
}

const LOGIN_LABEL: Record<LakeLogin['status'], string> = {
  active: t('openData.logins.active'),
  expired: t('openData.logins.expired'),
  suspended: t('openData.logins.suspended'),
  revoked: t('openData.logins.revoked'),
}

function LakeLogins({
  workspaceId,
  canIssue,
  hasTables,
  firstTable,
}: {
  workspaceId: string
  canIssue: boolean
  hasTables: boolean
  firstTable: string | null
}) {
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)

  const [revealed, setRevealed] = useState<
    (LakeLoginSecret & { name: string }) | null
  >(null)

  const [revoking, setRevoking] = useState<LakeLogin | null>(null)
  const [engine, setEngine] = useState<SnippetEngine>('duckdb')

  const connection = useQuery({
    queryKey: sqlConnectionQueryKey,
    queryFn: () => getSqlConnectionFn(),
  })

  const logins = useQuery({
    queryKey: openDataKeys.lakeLogins(workspaceId),
    queryFn: () => fetchLakeLogins(dataClient, workspaceId),
    enabled: hasTables,
  })

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: openDataKeys.lakeLogins(workspaceId),
    })

  const revoke = useMutation({
    mutationFn: (login: LakeLogin) =>
      revokeLakeLogin(dataClient, workspaceId, login.id),
    onSuccess: () => void invalidate(),
    onError: (e) => toast(describeOpenDataError(e)),
  })

  const [appUrl, setAppUrl] = useState('')

  useEffect(() => setAppUrl(window.location.origin), [])

  const rows = (logins.data ?? []).filter((l) => l.status !== 'revoked')
  const setUp = canIssue && connection.data != null

  const snippets =
    setUp && connection.data && appUrl
      ? lakeSnippets({
          workspaceId,
          appUrl,
          host: connection.data.host,
          port: connection.data.port,
          database: connection.data.database,
          username: revealed?.username ?? '<login username>',
          secret: revealed?.secret ?? '<login password>',
        })
      : null

  return (
    <Section
      title={t('openData.logins.title')}
      count={rows.length}
      action={
        setUp ? (
          <Button size="sm" icon="plus" onClick={() => setCreateOpen(true)}>
            {t('openData.logins.create')}
          </Button>
        ) : null
      }
    >
      {!setUp && connection.isSuccess ? (
        <Notice tone="info">{t('openData.logins.notReady')}</Notice>
      ) : null}
      {revealed ? (
        <div className="flex flex-col gap-3 rounded-md bg-warning-wash p-3">
          <Notice tone="warn" className="p-0">
            {t('openData.logins.copyNow')}
          </Notice>
          <Secret
            value={revealed.username}
            copyLabel={t('openData.logins.copyUser')}
          />
          <Secret
            value={revealed.secret}
            copyLabel={t('openData.logins.copyPassword')}
          />
          <div>
            <Button size="sm" onClick={() => setRevealed(null)}>
              {t('openData.logins.stored')}
            </Button>
          </div>
        </div>
      ) : null}
      <ConnectSnippets
        snippets={snippets}
        engine={engine}
        onEngine={setEngine}
        firstTable={firstTable}
      />
      {rows.length === 0 && logins.isSuccess ? (
        <Muted>{t('openData.logins.none')}</Muted>
      ) : null}
      <LakeLoginTable rows={rows} onRevoke={setRevoking} />

      <CreateLoginDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        workspaceId={workspaceId}
        onCreated={(secret) => {
          setRevealed(secret)
          void invalidate()
        }}
      />

      <ConfirmRemoveDialog
        open={revoking !== null}
        onOpenChange={(o) => (o ? null : setRevoking(null))}
        title={t('openData.logins.revokeTitle')}
        body={t('openData.logins.revokeBody')}
        cancelLabel={t('common.actions.cancel')}
        confirmLabel={t('openData.logins.revoke')}
        confirming={revoke.isPending}
        onConfirm={() => {
          if (revoking) revoke.mutate(revoking)
          setRevoking(null)
        }}
      />
    </Section>
  )
}
