export interface RateLimitDecision {
  allowed: boolean

  retryAfterSeconds?: number
}

export interface RateLimiter {
  hit: (key: string, now?: number) => RateLimitDecision
}

export interface RateLimitOptions {
  maxRequests: number
  windowSeconds: number
}

export const RATE_LIMIT_SCOPE_DB = 'db'
export const RATE_LIMIT_SCOPE_FILES = 'files'

const PRUNE_THRESHOLD = 10_000

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const { maxRequests, windowSeconds } = options
  const counters = new Map<string, { window: number; count: number }>()
  let prunedWindow = -1

  return {
    hit(key: string, now: number = Date.now()): RateLimitDecision {
      const window = Math.floor(now / 1000 / windowSeconds)
      const entry = counters.get(key)

      if (!entry || entry.window !== window) {
        if (counters.size > PRUNE_THRESHOLD && prunedWindow !== window) {
          prunedWindow = window

          for (const [k, v] of counters) {
            if (v.window < window) counters.delete(k)
          }
        }

        counters.set(key, { window, count: 1 })

        return { allowed: true }
      }

      entry.count += 1

      if (entry.count > maxRequests) {
        return {
          allowed: false,
          retryAfterSeconds:
            windowSeconds - Math.floor((now / 1000) % windowSeconds),
        }
      }

      return { allowed: true }
    },
  }
}

export function defaultRateLimitOptions(envSource: {
  SHEETBASE_RATE_LIMIT_MAX?: number
  SHEETBASE_RATE_LIMIT_WINDOW_SECONDS?: number
}): RateLimitOptions {
  return {
    maxRequests: envSource.SHEETBASE_RATE_LIMIT_MAX ?? 600,
    windowSeconds: envSource.SHEETBASE_RATE_LIMIT_WINDOW_SECONDS ?? 60,
  }
}

// A person in the browser makes far more calls than a script with a token: one
// page open is 20 to 70 reads (a dataset page is about 68), and every pane
// loads its own page. 3,000 a minute is about 40 dataset pages a minute, more
// than anyone clicks, and still stops a loop that hammers the API.
export const SESSION_RATE_LIMIT_DEFAULT = 3_000

export function sessionRateLimitOptions(envSource: {
  SHEETBASE_RATE_LIMIT_MAX?: number
  SHEETBASE_RATE_LIMIT_SESSION_MAX?: number
  SHEETBASE_RATE_LIMIT_WINDOW_SECONDS?: number
}): RateLimitOptions {
  // An installer who raised the general cap (the journeys run at 100,000)
  // never meant sessions to stay lower than that.
  const floor = Math.max(
    SESSION_RATE_LIMIT_DEFAULT,
    envSource.SHEETBASE_RATE_LIMIT_MAX ?? 0,
  )

  return {
    maxRequests: envSource.SHEETBASE_RATE_LIMIT_SESSION_MAX ?? floor,
    windowSeconds: envSource.SHEETBASE_RATE_LIMIT_WINDOW_SECONDS ?? 60,
  }
}
