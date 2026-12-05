import { useRequest } from 'nitro/context'
import type { FieldContext, RequestLogger } from 'evlog'

export function annotateRequest(fields: FieldContext): void {
  try {
    currentLog()?.set(fields)
  } catch {
    // Not inside a Nitro request.
  }
}

export function setRequestLevel(level: 'warn' | 'error'): void {
  try {
    currentLog()?.setLevel(level)
  } catch {
    // Not inside a Nitro request.
  }
}

function currentLog(): RequestLogger | undefined {
  // SAFETY: evlog's Nitro plugin is the only writer of `request.context.log`, and it

  return (useRequest().context as { log?: RequestLogger }).log
}
