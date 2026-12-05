export const CHANGE_REASON_REQUIRED_CODE = 'SB114'

export const CHANGE_REASON_WINDOW_MS = 5 * 60 * 1000

type Asker = () => Promise<string | null>

let asker: Asker | null = null
let remembered: { reason: string; at: number } | null = null
let pending: Promise<string | null> | null = null

export function registerChangeReasonAsker(next: Asker | null): void {
  asker = next
}

export function rememberedChangeReason(now = Date.now()): string | null {
  if (!remembered) return null

  if (now - remembered.at > CHANGE_REASON_WINDOW_MS) {
    remembered = null

    return null
  }

  return remembered.reason
}

export function rememberChangeReason(reason: string, now = Date.now()): void {
  remembered = { reason, at: now }
}

export function forgetChangeReason(): void {
  remembered = null
}

export function askForChangeReason(): Promise<string | null> {
  const known = rememberedChangeReason()

  if (known) return Promise.resolve(known)

  if (!asker) return Promise.resolve(null)

  if (!pending) {
    pending = asker()
      .then((reason) => {
        const trimmed = reason?.trim() ?? ''

        if (!trimmed) return null
        rememberChangeReason(trimmed)

        return trimmed
      })
      .finally(() => {
        pending = null
      })
  }

  return pending
}
