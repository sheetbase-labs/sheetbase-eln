import * as React from 'react'

import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { DescriptionList } from '#/components/ui/layout'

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
        <p className="text-caption text-fg-muted">Loading sample summary…</p>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div role="status" className="space-y-2 py-2">
        <p className="text-caption text-fg-muted">{state.message}</p>
        <Button type="button" variant="secondary" size="sm" onClick={load}>
          Retry
        </Button>
      </div>
    )
  }

  if (!state.summary) {
    return (
      <div className="py-2">
        <p className="text-caption text-fg-muted">No summary available.</p>
      </div>
    )
  }

  return (
    <div className="space-y-2 py-1">
      <div>
        <p className="text-prose font-semibold">{state.summary.heading}</p>
        {state.summary.subheading ? (
          <p className="text-caption text-fg-muted">
            {state.summary.subheading}
          </p>
        ) : null}
      </div>
      <Card padding="sm" className="rounded-md">
        <DescriptionList
          items={state.summary.rows.map((row) => [row.label, row.value])}
        />
      </Card>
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
