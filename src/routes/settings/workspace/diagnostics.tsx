import { t } from '#/copy'
import type { CopyKey } from '#/copy'
import { useState } from 'react'
import { WorkspaceAdminRefusal } from './-admin-refusal'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { CopyButton } from '#/components/ui/copy-button'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { EmptyState } from '#/components/ui/empty-state'
import { DescriptionList, Section } from '#/components/ui/layout'
import { Skeleton } from '#/components/ui/skeleton'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { toast } from '#/components/ui/sonner'
import {
  SettingsBody,
  SettingsHeader,
} from '#/components/settings/settings-page'
import {
  fetchConnectorDiagnosticsFn,
  fetchDiagnosticsFn,
  fetchRunHealthFn,
} from '#/lib/admin-platform'
import type {
  ConnectorDiagnosticsResult,
  DiagnosticsResult,
  RunHealthResult,
} from '#/lib/admin-platform'
import { useHelp } from '#/lib/help'
import { sentenceCase } from '#/lib/sentence-case'
import { cn } from '#/lib/utils'
import { canOpenSettings } from '#/lib/settings-access'
import { formatDate } from '#/lib/format-date'
import { Card } from '#/components/ui/card'

const diagnosticsKey = (workspaceId: string) => [
  'admin-diagnostics',
  workspaceId,
]

const runHealthKey = (workspaceId: string) => [
  'admin',
  workspaceId,
  'run-health',
]

const connectorsKey = (workspaceId: string) => [
  'admin',
  workspaceId,
  'connector-diagnostics',
]

export const Route = createFileRoute('/settings/workspace/diagnostics')({
  validateSearch: (search): DiagnosticsSearch => ({
    state:
      search.state === 'denied' || search.state === 'clear'
        ? search.state
        : undefined,
  }),
  component: Diagnostics,
})

interface DiagnosticsSearch {
  state?: 'denied' | 'clear'
}

type Check = {
  key: string
  name: string
  status: string
  tone: Tone
  detail: string

  lastRunAt: string | null
  lastRunKind: 'checked' | 'ran'
  link?: { to: string; label: string }
}

function Diagnostics() {
  const { context } = Route.useRouteContext()
  const { state } = Route.useSearch()
  const workspaceId = context.workspace?.id ?? ''
  const admin = canOpenSettings(context.workspace, 'diagnostics')
  const help = useHelp()
  const queryClient = useQueryClient()
  const [running, setRunning] = useState(false)

  const diagnostics = useQuery({
    queryKey: diagnosticsKey(workspaceId),
    queryFn: () => fetchDiagnosticsFn({ data: { workspaceId } }),
    enabled: Boolean(workspaceId) && admin,
  })

  const runHealth = useQuery({
    queryKey: runHealthKey(workspaceId),
    queryFn: () => fetchRunHealthFn({ data: { workspaceId } }),
    enabled: Boolean(workspaceId) && admin,
  })

  const connectors = useQuery({
    queryKey: connectorsKey(workspaceId),
    queryFn: () => fetchConnectorDiagnosticsFn({ data: { workspaceId } }),
    enabled: Boolean(workspaceId) && admin,
  })

  if (!admin || state === 'denied') {
    return (
      <WorkspaceAdminRefusal
        workspaceId={workspaceId}
        title={t('settings.diagnostics.diagnostics')}
        reason={t('settings.diagnostics.onlyWorkspaceAdmins')}
        description={t('settings.diagnostics.diagnosticsShowSystem')}
      />
    )
  }

  if (diagnostics.isPending) {
    return (
      <>
        <SettingsHeader title={t('settings.diagnostics.diagnostics')} />
        <div
          className="flex flex-col gap-3 px-6 py-5"
          aria-busy="true"
          aria-label={t('settings.diagnostics.loadingDiagnosticsAria')}
        >
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-80" />
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-9" />
          ))}
        </div>
      </>
    )
  }

  if (diagnostics.isError) {
    return (
      <>
        <SettingsHeader title={t('settings.diagnostics.diagnostics')} />
        <SettingsBody>
          <EmptyState
            icon="warn"
            title={t('settings.diagnostics.diagnosticsCouldLoaded')}
            description={t(
              'settings.diagnostics.checkConnectionTryDescription',
            )}
            action={
              <Button
                onClick={() => {
                  void diagnostics.refetch()
                  void runHealth.refetch()
                  void connectors.refetch()
                }}
              >
                {t('common.actions.tryAgain')}
              </Button>
            }
          />
        </SettingsBody>
      </>
    )
  }

  const d = diagnostics.data
  const checks = buildChecks(d, runHealth.data, connectors.data)

  const problems = checks.filter(
    (c) => c.tone === 'bad' || c.tone === 'warn',
  ).length

  async function runAll() {
    setRunning(true)
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: diagnosticsKey(workspaceId),
      }),
      queryClient.invalidateQueries({
        queryKey: runHealthKey(workspaceId),
      }),
      queryClient.invalidateQueries({
        queryKey: connectorsKey(workspaceId),
      }),
    ])
    setRunning(false)
    toast(t('settings.diagnostics.checksFinishedToast'), {
      description: t('settings.diagnostics.needAttentionDescription', {
        problems,
      }),
    })
  }

  return (
    <>
      <SettingsHeader
        title={t('settings.diagnostics.diagnostics')}
        actions={
          <>
            <Button
              variant="primary"
              icon="play"
              disabled={running}
              onClick={() => void runAll()}
            >
              {running
                ? t('settings.diagnostics.runningChecks')
                : t('settings.diagnostics.runChecks')}
            </Button>
          </>
        }
      >
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          {problems ? (
            <Status tone="warn">
              {problems === 1
                ? '1 check needs attention'
                : `${problems} checks need attention`}
            </Status>
          ) : null}
          <span>
            {t('settings.diagnostics.checksRunLive', {
              build: help?.release.validation.label ?? 'running here',
            })}
          </span>
        </span>
      </SettingsHeader>

      <SettingsBody>
        <Section title={t('settings.diagnostics.systemChecks')} wide>
          <div
            aria-busy={running || undefined}
            className="rounded-md border border-border"
          >
            <ul data-full-width className="m-0 list-none p-0">
              {checks.map((c, i) => (
                <CheckRow
                  key={c.key}
                  c={c}
                  running={running}
                  last={i === checks.length - 1}
                />
              ))}
            </ul>
          </div>
        </Section>
        <RecentFailures runs={runHealth.data?.failed ?? []} state={state} />
        <DeploymentDetails diagnostics={d} />
      </SettingsBody>
    </>
  )
}

function RecentFailures({
  runs,
  state,
}: {
  runs: RunHealthResult['failed']
  state: DiagnosticsSearch['state']
}) {
  const failures =
    state === 'clear'
      ? []
      : runs.slice(0, 20).map((run) => ({
          id: run.id,
          area:
            run.kind === 'pipeline'
              ? t('settings.diagnostics.pipelineRun')
              : run.kind === 'connector'
                ? t('settings.diagnostics.connectorRun')
                : t('settings.diagnostics.webhookDelivery'),
          message: run.error_message ?? run.error_code ?? 'Failed',
          record: run.label,

          requestId: run.id,
          time: formatDate(run.finishedAt ?? run.startedAt, {
            year: false,
            time: true,
          }),
        }))

  const failureColumns: RegistryColumn<(typeof failures)[number]>[] = [
    {
      id: 'time',
      header: 'Time',
      meta: { headerClassName: 'pl-3!', cellClassName: 'pl-3!' },
      cell: ({ row }) => row.original.time,
    },
    {
      id: 'area',
      header: 'Area',
      cell: ({ row }) => row.original.area,
    },
    {
      id: 'message',
      header: 'Message',
      meta: {
        cellClassName: 'min-w-[260px] whitespace-normal py-1.5! leading-[17px]',
      },
      cell: ({ row }) => row.original.message,
    },
    {
      id: 'record',
      header: 'Record',
      meta: { cellClassName: 'mono' },
      cell: ({ row }) => row.original.record ?? '—',
    },
    {
      id: 'requestId',
      header: t('settings.diagnostics.requestId'),
      cell: ({ row }) => <RequestIdCell id={row.original.requestId} />,
    },
  ]

  return (
    <Section
      title={t('settings.diagnostics.recentFailures')}
      count={failures.length}
      wide
      description={
        failures.length
          ? t('settings.diagnostics.failuresRecentPipeline')
          : undefined
      }
      action={
        <Link to="/settings/workspace/audit" className="text-label">
          {t('settings.diagnostics.auditLog')}
        </Link>
      }
    >
      {failures.length ? (
        <>
          <ul className="m-0 list-none rounded-md border border-border p-0 md:hidden">
            {failures.map((e) => (
              <li
                key={e.id}
                className="flex flex-col gap-0.5 border-b border-border-subtle px-3 py-2.5 last:border-b-0"
              >
                <span className="flex justify-between gap-2 text-label text-fg-muted">
                  <span>{e.area}</span>
                  <span className="num">{e.time}</span>
                </span>
                <span className="text-body leading-5">{e.message}</span>
                {e.record ? (
                  <span className="mono text-label text-fg-muted">
                    {e.record}
                  </span>
                ) : null}
                <span className="mt-0.5 flex items-center gap-1 text-label text-fg-muted">
                  <span>{t('settings.diagnostics.requestId')}</span>
                  <RequestIdCell id={e.requestId} />
                </span>
              </li>
            ))}
          </ul>
          <div className="overflow-x-auto rounded-md border border-border max-md:hidden">
            <RegistryGrid
              label={t('settings.diagnostics.recentFailures')}
              rows={failures}
              columns={failureColumns}
              getRowId={(failure) => failure.id}
              selectable={false}
            />
          </div>
        </>
      ) : (
        <EmptyState
          icon="check"
          title={t('settings.diagnostics.recentFailures2')}
          description={t('settings.diagnostics.anythingFailsImportDescription')}
          className="py-4"
        />
      )}
    </Section>
  )
}

function DeploymentDetails({
  diagnostics: d,
}: {
  diagnostics: DiagnosticsResult
}) {
  const help = useHelp()

  return (
    <Section
      title={t('settings.diagnostics.release')}
      description={
        help?.release.validation.tone === 'ok'
          ? t('settings.diagnostics.releasesUnderChangeControl')
          : t('settings.diagnostics.releasesValidatedBefore')
      }
    >
      <Card
        tone="plain"
        padding="lg"
        className="grid grid-cols-1 gap-x-8 gap-y-4 rounded-md lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
      >
        <DescriptionList
          labelWidth={130}
          className="text-body"
          items={[
            [
              'Release',
              <span>
                <span className="mono">{d.deployment.artifactVersion}</span>{' '}
                {d.deployment.artifactDigest === 'untracked' ? null : (
                  <span className="text-fg-muted">
                    build{' '}
                    <span className="mono">
                      {d.deployment.artifactDigest
                        .replace(/^sha256:/, '')
                        .slice(0, 12)}
                    </span>
                  </span>
                )}
              </span>,
            ],
            [
              'Validation',
              <Status
                tone={help?.release.validation.tone === 'ok' ? 'ok' : 'warn'}
              >
                {help?.release.validation.label ??
                  t('settings.diagnostics.developmentBuild')}
              </Status>,
            ],
            ['Environment', sentenceCase(d.deployment.environment)],
          ]}
        />
        <DescriptionList
          labelWidth={130}
          className="text-body"
          items={[
            [
              'Migration',
              <span>
                {d.migration.expected === 'untracked' ? null : (
                  <span className="mono">{d.migration.expected} </span>
                )}
                <Status
                  tone={
                    d.migration.status === 'compatible'
                      ? 'ok'
                      : d.migration.status === 'incompatible'
                        ? 'bad'
                        : 'warn'
                  }
                >
                  {sentenceCase(d.migration.status)}
                </Status>
              </span>,
            ],
            ...(d.deployment.secretSource === 'local-env'
              ? []
              : [
                  // SAFETY: DescriptionList entries are label/value pairs; this literal has exactly those two elements.
                  [
                    'Secrets kept in',
                    sentenceCase(d.deployment.secretSource),
                  ] as [string, React.ReactNode],
                ]),
            ['File storage', sentenceCase(d.config.fileBackend)],
            [
              t('settings.diagnostics.schemaVersion'),
              t('settings.diagnostics.schemaVersionValue', {
                count: d.schema.appliedCount,
              }),
            ],
          ]}
        />
      </Card>
    </Section>
  )
}

const WORKER_DETAIL = {
  child: 'settings.diagnostics.workerOwnProcess',
  inline: 'settings.diagnostics.workerInServer',
  external: 'settings.diagnostics.workerElsewhere',
  'on-demand': 'settings.diagnostics.workerOnDemand',
} satisfies Record<DiagnosticsResult['worker']['mode'], CopyKey>

function workerStatusLabel(worker: DiagnosticsResult['worker']): string {
  if (worker.unavailable) return 'Not installed'

  if (worker.running) return 'Running'

  return worker.mode === 'on-demand' ? 'Waiting for work' : 'Not running'
}

function buildChecks(
  d: DiagnosticsResult,
  runHealth: RunHealthResult | undefined,
  connectors: ConnectorDiagnosticsResult | undefined,
): Check[] {
  const healthTone: Tone =
    d.health.status === 'ready'
      ? 'ok'
      : d.health.status === 'degraded'
        ? 'warn'
        : 'bad'

  const checks: Check[] = [
    {
      key: 'database',
      name: 'Database',
      status: d.health.database.ok ? 'Healthy' : 'Down',
      tone: d.health.database.ok ? 'ok' : 'bad',
      detail: t('settings.diagnostics.respondsMs', {
        latencyMs: d.health.database.latencyMs,
      }),
      lastRunAt: d.checkedAt,
      lastRunKind: 'checked',
    },
    {
      key: 'postgrest',
      name: 'REST API',
      status: d.health.postgrest.ok ? 'Healthy' : 'Down',
      tone: d.health.postgrest.ok ? 'ok' : 'bad',
      detail: t('settings.diagnostics.respondsMs', {
        latencyMs: d.health.postgrest.latencyMs,
      }),
      lastRunAt: d.checkedAt,
      lastRunKind: 'checked',
    },
    {
      key: 'migration',
      name: 'Schema migration',
      status:
        d.migration.status === 'compatible'
          ? 'Compatible'
          : d.migration.status === 'incompatible'
            ? 'Incompatible'
            : 'Not checked',
      tone:
        d.migration.status === 'compatible'
          ? 'ok'
          : d.migration.status === 'incompatible'
            ? 'bad'
            : 'warn',
      detail:
        d.migration.expected === 'untracked'
          ? t('settings.diagnostics.buildReportSchema')
          : d.migration.status === 'compatible'
            ? t('settings.diagnostics.releaseSchema')
            : d.migration.status === 'incompatible'
              ? t('settings.diagnostics.otherSchema')
              : t('settings.diagnostics.uncheckedSchema'),
      lastRunAt: d.migration.status === 'not_checked' ? null : d.checkedAt,
      lastRunKind: 'checked',
    },
    {
      key: 'scheduler',
      name: 'Scheduler',
      status: d.scheduler.enabled ? 'Running' : 'Disabled',
      tone: d.scheduler.enabled ? 'ok' : 'warn',
      detail: `${d.scheduler.enabledScheduleCount} enabled schedules · sweep every ${d.scheduler.sweepIntervalSeconds}s`,
      lastRunAt: d.scheduler.lastSweepAt,
      lastRunKind: 'ran',
    },
    {
      key: 'worker',
      name: t('settings.diagnostics.backgroundWorker'),
      status: workerStatusLabel(d.worker),
      // A worker that only runs when needed is stopped most of the time.
      tone:
        d.worker.running ||
        (d.worker.mode === 'on-demand' && !d.worker.unavailable)
          ? 'ok'
          : 'bad',
      detail: d.worker.unavailable
        ? t('settings.diagnostics.workerNotInstalled')
        : t(WORKER_DETAIL[d.worker.mode]),
      lastRunAt: d.worker.lastSeenAt,
      lastRunKind: 'checked',
    },
    {
      key: 'executor',
      name: 'Pipeline executor',
      status: d.pipelineExecutor.recentFailures ? 'Failures' : 'Healthy',
      tone: d.pipelineExecutor.recentFailures ? 'warn' : 'ok',
      detail: `${d.pipelineExecutor.activeRuns} active · ${d.pipelineExecutor.recentFailures} recent failures`,
      lastRunAt: d.lastPipelineRunAt,
      lastRunKind: 'ran',
    },
    ...(connectors
      ? ([
          {
            key: 'connectors',
            name: 'Connector deliveries',
            status: connectors.recentFailures ? 'Failures' : 'Healthy',
            tone: connectors.recentFailures ? 'warn' : 'ok',
            detail: `${connectors.activeConnectors} active · ${connectors.recentFailures} recent failures${connectors.missingSecrets ? ` · ${connectors.missingSecrets} missing secrets` : ''}`,
            lastRunAt: d.lastConnectorRunAt,
            lastRunKind: 'ran',
            link: {
              to: '/settings/workspace/integrations',
              label: t('settings.diagnostics.integrations'),
            },
          },
        ] satisfies Check[])
      : []),
    {
      key: 'webhooks',
      name: 'Webhook deliveries',
      status:
        runHealth && runHealth.webhook.deadLetter24h
          ? 'Dead letters'
          : runHealth
            ? 'Healthy'
            : 'Not monitored',
      tone: runHealth
        ? runHealth.webhook.deadLetter24h
          ? 'warn'
          : 'ok'
        : 'none',
      detail: runHealth
        ? `${runHealth.webhook.deadLetter24h} dead-letter in 24h · ${runHealth.webhook.retryDebt} awaiting retry`
        : t('settings.diagnostics.checkExistsYet'),
      lastRunAt: runHealth ? d.lastWebhookDeliveryAt : null,
      lastRunKind: 'ran',
    },
    goLiveSignIn(d),
    goLiveEmail(d),
    goLiveBackup(d),
    goLiveStorage(d),
    {
      key: 'config',
      name: 'Configuration',
      status: d.config.connectorSecretEncryptionConfigured
        ? 'Healthy'
        : 'Review',
      tone: d.config.connectorSecretEncryptionConfigured ? 'ok' : 'warn',
      detail: `${d.config.authMode === 'github_oauth' ? 'GitHub sign-in' : 'No sign-in required'} · external API ${d.config.externalApiEnabled ? 'on' : 'off'} · metrics ${d.config.metricsEnabled ? 'on' : 'off'}`,
      lastRunAt: d.checkedAt,
      lastRunKind: 'checked',
    },
  ]

  if (healthTone === 'warn' && checks[0]?.tone === 'ok') {
    checks[0].status = 'Degraded'
    checks[0].tone = 'warn'
  }

  return checks
}

function goLiveSignIn(d: DiagnosticsResult): Check {
  const { open, methods } = d.goLive.signIn

  return {
    key: 'sign-in',
    name: t('settings.diagnostics.signInCheck'),
    status: open ? 'Open to everyone' : methods.length ? 'Ready' : 'Not set up',
    tone: open || !methods.length ? 'warn' : 'ok',
    detail: open
      ? t('settings.diagnostics.signInOpen')
      : methods.length
        ? t('settings.diagnostics.signInMethods', {
            methods: methods.join(', '),
          })
        : t('settings.diagnostics.signInNone'),
    lastRunAt: d.checkedAt,
    lastRunKind: 'checked',
  }
}

function goLiveEmail(d: DiagnosticsResult): Check {
  const ready = d.goLive.email.configured

  return {
    key: 'email',
    name: t('settings.diagnostics.emailCheck'),
    status: ready ? 'Ready' : 'Not set up',
    tone: ready ? 'ok' : 'warn',
    detail: ready
      ? t('settings.diagnostics.emailReady')
      : t('settings.diagnostics.emailMissing'),
    lastRunAt: d.checkedAt,
    lastRunKind: 'checked',
  }
}

function goLiveBackup(d: DiagnosticsResult): Check {
  const { source, lastBackupAt, unreadable, app } = d.goLive.backup

  const base = {
    key: 'backups',
    name: t('settings.diagnostics.backupCheck'),
    lastRunAt: lastBackupAt,
    lastRunKind: 'ran' as const,
    link: {
      to: '/settings/workspace/backups',
      label: t('settings.diagnostics.backupLink'),
    },
  }

  if (source === 'app' && app) {
    if (app.lastFailedAt) {
      return {
        ...base,
        status: 'Failed',
        tone: 'bad',
        detail: t('settings.diagnostics.backupFailed', {
          when: formatDate(app.lastFailedAt, { year: false, time: true }),
          reason: app.lastFailure ?? '',
        }),
      }
    }

    if (!lastBackupAt) {
      return {
        ...base,
        status: app.enabled ? 'Waiting for first backup' : 'Off',
        tone: 'warn',
        detail: t(
          app.enabled
            ? 'settings.diagnostics.backupWaiting'
            : 'settings.diagnostics.backupOff',
        ),
      }
    }

    return {
      ...base,
      status: app.late
        ? 'Out of date'
        : app.separate
          ? 'Up to date'
          : 'Same database',
      tone: app.late || !app.separate ? 'warn' : 'ok',
      detail: t(
        app.late
          ? 'settings.diagnostics.backupLate'
          : app.separate
            ? 'settings.diagnostics.backupFresh'
            : 'settings.diagnostics.backupSameDatabase',
        { when: formatDate(lastBackupAt, { year: false, time: true }) },
      ),
    }
  }

  if (source === 'folder' && lastBackupAt) {
    const ageMs = Date.now() - new Date(lastBackupAt).getTime()
    const stale = ageMs > 26 * 60 * 60 * 1000

    return {
      ...base,
      status: stale ? 'Out of date' : 'Up to date',
      tone: stale ? 'warn' : 'ok',
      detail: t(
        stale
          ? 'settings.diagnostics.backupStale'
          : 'settings.diagnostics.backupFresh',
        { when: formatDate(lastBackupAt, { year: false, time: true }) },
      ),
    }
  }

  if (source === 'folder' && unreadable) {
    return {
      ...base,
      status: 'Unreadable',
      tone: 'warn',
      detail: t('settings.diagnostics.backupUnreadable'),
    }
  }

  if (source === 'host') {
    return {
      ...base,
      status: 'Handled by host',
      tone: 'none',
      detail: t('settings.diagnostics.backupHost'),
    }
  }

  return {
    ...base,
    status: 'Not set up',
    tone: 'warn',
    detail: t('settings.diagnostics.backupNone'),
  }
}

function goLiveStorage(d: DiagnosticsResult): Check {
  const backend = d.config.fileBackend

  return {
    key: 'file-storage',
    name: t('settings.diagnostics.fileStorageCheck'),
    status: backend === 'local' ? 'On this server' : sentenceCase(backend),
    tone: backend === 'local' ? 'warn' : 'ok',
    detail: t(
      backend === 's3'
        ? 'settings.diagnostics.fileStorageS3'
        : backend === 'local'
          ? 'settings.diagnostics.fileStorageLocal'
          : 'settings.diagnostics.fileStorageDatabase',
    ),
    lastRunAt: d.checkedAt,
    lastRunKind: 'checked',
  }
}

function CheckRow({
  c,
  running,
  last,
}: {
  c: Check
  running: boolean
  last: boolean
}) {
  const cls =
    c.tone === 'bad'
      ? 'text-danger-text'
      : c.tone === 'warn'
        ? 'text-warning-text'
        : undefined

  return (
    <li
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-3 py-2.5 md:grid-cols-[200px_150px_minmax(0,1fr)_auto] md:items-center',
        !last && 'border-b border-border-subtle',
      )}
    >
      <span className="text-body font-medium">{c.name}</span>
      <span className="text-label">
        {running ? (
          <Status tone="progress">{t('settings.diagnostics.checking')}</Status>
        ) : (
          <span className={cn('inline-flex', cls)}>
            <Status tone={c.tone}>{c.status}</Status>
          </span>
        )}
      </span>
      <span className="col-span-2 text-label leading-[18px] text-fg-muted md:col-span-1">
        {c.detail}
        {c.link ? (
          <>
            {' '}
            · <Link to={c.link.to}>{c.link.label}</Link>
          </>
        ) : null}
      </span>
      <span className="num text-label text-fg-muted md:text-right">
        {running ? null : c.lastRunAt ? (
          <>
            {c.lastRunKind === 'ran'
              ? t('settings.diagnostics.lastRan')
              : 'Checked'}{' '}
            {formatDate(c.lastRunAt, { year: false, time: true })}
          </>
        ) : (
          <span className="text-fg-faint">
            {t('settings.diagnostics.recordYet')}
          </span>
        )}
      </span>
    </li>
  )
}

function RequestIdCell({ id }: { id: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="mono text-label">{id}</span>
      <CopyButton
        value={id}
        size="icon"
        aria-label={t('settings.diagnostics.copyRequestIdAria', { id })}
        copiedMessage={t('settings.diagnostics.copied', { id })}
      />
    </span>
  )
}
