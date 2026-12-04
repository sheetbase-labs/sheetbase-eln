import * as React from 'react'

export function RecordHeaderIdentity({
  recordType,
  identifier,
  status,
  phase,
}: {
  recordType: string
  identifier?: string
  status?: React.ReactNode
  phase?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-semibold text-fg-muted">{recordType}</span>
      {identifier ? (
        <span className="font-mono text-xs tabular-nums text-fg-muted">
          {identifier}
        </span>
      ) : null}
      {status ? <span className="ml-1">{status}</span> : null}
      {phase ? <span>{phase}</span> : null}
    </div>
  )
}
