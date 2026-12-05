const STORAGE_KEY = 'sheetbase-client-id'

export function getOrCreateClientId(
  storage: Storage | null = safeSessionStorage(),
): string | null {
  if (!storage) return null
  const existing = storage.getItem(STORAGE_KEY)

  if (existing) return existing
  const id = newClientId()

  try {
    storage.setItem(STORAGE_KEY, id)
  } catch {
    return id
  }

  return id
}

export function getClientId(
  storage: Storage | null = safeSessionStorage(),
): string | null {
  if (!storage) return null

  return storage.getItem(STORAGE_KEY)
}

function newClientId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  }
}

function safeSessionStorage(): Storage | null {
  if (typeof window === 'undefined') return null

  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export const CLIENT_ID_HEADER = 'x-sheetbase-client-id'
