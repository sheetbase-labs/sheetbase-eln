import { EmptyState } from '#/components/ui/empty-state'
import { Status } from '#/components/ui/status'
import { t } from '#/copy'
import type { PluginRunLog } from '#/lib/extensions/run-logs-client'
import { formatRelativeTime } from '#/lib/notebook-data'

const took = (ms: number) =>
  ms < 1000
    ? t('plugins.admin.logs.took', { ms: String(ms) })
    : t('plugins.admin.logs.tookSeconds', { seconds: (ms / 1000).toFixed(1) })

export function PluginRunEntry({ run }: { run: PluginRunLog }) {
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Status tone={run.ok ? 'ok' : 'bad'}>
          {run.ok
            ? t('plugins.admin.logs.worked')
            : t('plugins.admin.logs.failed')}
        </Status>
        <span className="font-mono text-body text-fg">
          {run.kind}
          {run.entry ? ` · ${run.entry}` : ''}
        </span>
        <span className="ml-auto text-caption text-fg-muted tabular-nums">
          {formatRelativeTime(run.created_at)} · {took(run.duration_ms)}
        </span>
      </div>
      {run.error ? (
        <p className="rounded-md bg-danger-subtle px-3 py-2 font-mono text-caption break-words whitespace-pre-wrap text-danger">
          {run.error}
        </p>
      ) : null}
      {run.output.length > 0 ? (
        <pre
          aria-label={t('plugins.admin.logs.printed')}
          className="max-h-48 overflow-auto rounded-md bg-surface-muted px-3 py-2 font-mono text-caption break-words whitespace-pre-wrap text-fg-secondary"
        >
          {run.output.join('\n')}
        </pre>
      ) : null}
    </li>
  )
}

export function PluginRunList({ runs }: { runs: PluginRunLog[] }) {
  if (runs.length === 0)
    return (
      <EmptyState
        icon="plug"
        title={t('plugins.admin.logs.empty')}
        description={t('plugins.admin.logs.emptyBody')}
      />
    )

  return (
    <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
      {runs.map((run) => (
        <PluginRunEntry key={run.id} run={run} />
      ))}
    </ul>
  )
}
