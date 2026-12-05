import { z } from 'zod'

declare const __SHEETBASE_NOW__: string | undefined

const processSchema = z.object({
  env: z.record(z.string(), z.string().optional()),
})

const PINNED = resolvePinnedNow()

function resolvePinnedNow(): Date | null {
  const raw = readPinnedValue()

  if (!raw) return null
  const parsed = new Date(raw)

  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function readPinnedValue(): string | null {
  const runtime = processSchema.safeParse({
    env: typeof process === 'undefined' ? {} : { ...process.env },
  })

  if (runtime.success) {
    const environment = runtime.data.env.SHEETBASE_ENV

    if (environment === 'development' || environment === 'test') {
      const pinned = runtime.data.env.SHEETBASE_NOW

      if (pinned) return pinned
    }
  }

  return buildPinnedValue()
}

function buildPinnedValue(): string | null {
  try {
    return __SHEETBASE_NOW__ ?? null
  } catch {
    return null
  }
}

export function isClockPinned(): boolean {
  return PINNED !== null
}

export function now(): Date {
  return PINNED ? new Date(PINNED.getTime()) : new Date()
}
