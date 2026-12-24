import { useSyncExternalStore } from 'react'

// The data API answers 429 with a retry-after when a session asks for too
// much in a minute. A read waits that long and asks again once, so the list
// stays in its loading state instead of showing an error.

export const LONG_WAIT_MS = 5_000

const MAX_RETRY_AFTER_SECONDS = 60

const SPREAD_MS = 2_000

let waitingUntil: number | null = null
let holds = 0
const listeners = new Set<() => void>()

function announce(): void {
  for (const listener of listeners) listener()
}

export function retryDelayMs(
  retryAfter: string | null,
  random: () => number = Math.random,
): number {
  const parsed = Number(retryAfter)

  const seconds =
    Number.isFinite(parsed) && parsed > 0
      ? Math.min(parsed, MAX_RETRY_AFTER_SECONDS)
      : 1

  // Panes that were turned away together must not all come back together.
  return Math.round(seconds * 1000 + random() * SPREAD_MS)
}

export async function waitOutRateLimit(
  retryAfter: string | null,
  now: () => number = Date.now,
): Promise<void> {
  const delay = retryDelayMs(retryAfter)
  const until = now() + delay

  holds += 1
  waitingUntil = Math.max(waitingUntil ?? 0, until)
  announce()

  try {
    await new Promise((resolve) => setTimeout(resolve, delay))
  } finally {
    holds -= 1

    if (holds === 0) waitingUntil = null
    announce()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function rateLimitWaitUntil(): number | null {
  return waitingUntil
}

export function useRateLimitWaitUntil(): number | null {
  return useSyncExternalStore(subscribe, rateLimitWaitUntil, () => null)
}
