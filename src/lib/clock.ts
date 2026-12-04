declare const __SHEETBASE_NOW__: string | undefined

const PINNED = resolvePinnedNow()

function resolvePinnedNow(): Date | null {
  const raw = readPinnedValue()

  if (!raw) return null
  const parsed = new Date(raw)

  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function readPinnedValue(): string | null {
  if (typeof process !== 'undefined') {
    const environment = process.env.SHEETBASE_ENV

    if (environment === 'development' || environment === 'test') {
      if (process.env.SHEETBASE_NOW) return process.env.SHEETBASE_NOW
    }
  }

  if (typeof __SHEETBASE_NOW__ === 'string' && __SHEETBASE_NOW__) {
    return __SHEETBASE_NOW__
  }

  return null
}

export function isClockPinned(): boolean {
  return PINNED !== null
}

export function now(): Date {
  return PINNED ? new Date(PINNED.getTime()) : new Date()
}
