import * as React from 'react'

import { Button } from '#/components/ui/button'

export interface SampleSummaryRow {
  label: string
  value: string
}

export interface SampleSummary {
  heading: string
  subheading?: string
  rows: SampleSummaryRow[]
}

export function SampleExtensionPanel({
  loadSummary,
  onOpenRecord,
}: {
  loadSummary: () => Promise<SampleSummary | null>

  onOpenRecord?: () => void
}) {
  const [state, setState] = React.useState<
    | { status: 'loading' }
    | { status: 'loaded'; summary: SampleSummary | null }
    | { status: 'error'; message: string }
  >({ status: 'loading' })

  const load = React.useCallback(() => {
    setState({ status: 'loading' })
    loadSummary().then(
      (summary) => setState({ status: 'loaded', summary }),
      (cause: unknown) =>
        setState({
          status: 'error',
          message:
            cause instanceof Error
              ? cause.message
              : 'Could not load the sample summary.',
        }),
    )
  }, [loadSummary])

  React.useEffect(() => {
    load()
  }, [load])

  if (state.status === 'loading') {
    return (
      <div role="status" aria-busy="true" className="space-y-2 py-2">
        <p className="text-xs text-fg-muted">Loading sample summary…</p>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div role="status" className="space-y-2 py-2">
        <p className="text-xs text-fg-muted">{state.message}</p>
        <Button type="button" variant="secondary" size="sm" onClick={load}>
          Retry
        </Button>
      </div>
    )
  }

  if (!state.summary) {
    return (
      <div className="py-2">
        <p className="text-xs text-fg-muted">No summary available.</p>
      </div>
    )
  }

  return (
    <div className="space-y-2 py-1">
      <div>
        <p className="text-sm font-semibold">{state.summary.heading}</p>
        {state.summary.subheading ? (
          <p className="text-xs text-fg-muted">{state.summary.subheading}</p>
        ) : null}
      </div>
      <dl className="divide-y divide-border rounded-md border border-border">
        {state.summary.rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-2 px-2 py-1.5"
          >
            <dt className="shrink-0 text-xs text-fg-muted">{row.label}</dt>
            <dd className="truncate text-xs text-fg">{row.value}</dd>
          </div>
        ))}
      </dl>
      {onOpenRecord ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onOpenRecord}
        >
          Open full record
        </Button>
      ) : null}
    </div>
  )
}
