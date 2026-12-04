import { z } from 'zod'

export interface DraftScope {
  userId: string
  recordId: string
}

export interface RetainedDraftStore<TDraft> {
  listScopes: (userId: string) => Promise<string[]>
  listDrafts: (scope: DraftScope) => Promise<TDraft[]>
}

export interface SignOutRetention {
  userId: string

  retained: number
  signedOutAt: string
}

export interface SignOutRetentionStorage {
  read: () => SignOutRetention | null
  write: (value: SignOutRetention) => void
  clear: () => void
}

export const SIGN_OUT_RETENTION_KEY = 'sheetbase.signed-out-retention'

const signOutRetentionSchema = z.object({
  userId: z.string().min(1),
  retained: z.number().finite(),
  signedOutAt: z.string(),
})

export function webSignOutRetentionStorage(
  storage: Storage,
): SignOutRetentionStorage {
  return {
    read() {
      try {
        const raw = storage.getItem(SIGN_OUT_RETENTION_KEY)

        if (!raw) return null
        const parsed: unknown = JSON.parse(raw)

        if (!signOutRetentionSchema.safeParse(parsed).success) return null

        // SAFETY: the schema checks every SignOutRetention field. Return the

        return parsed as SignOutRetention
      } catch {
        return null
      }
    },
    write(value) {
      try {
        storage.setItem(SIGN_OUT_RETENTION_KEY, JSON.stringify(value))
      } catch {
        /* private mode / disabled storage */
      }
    },
    clear() {
      try {
        storage.removeItem(SIGN_OUT_RETENTION_KEY)
      } catch {
        /* private mode / disabled storage */
      }
    },
  }
}

export function createInMemorySignOutRetentionStorage(
  initial: SignOutRetention | null = null,
): SignOutRetentionStorage {
  let value = initial

  return {
    read: () => value,
    write: (next) => {
      value = next
    },
    clear: () => {
      value = null
    },
  }
}

export async function countRetainedDrafts<TDraft>(
  store: RetainedDraftStore<TDraft>,
  userId: string,
): Promise<number> {
  let total = 0

  for (const recordId of await store.listScopes(userId)) {
    // react-doctor-disable-next-line async-await-in-loop
    total += (await store.listDrafts({ userId, recordId })).length
  }

  return total
}

export async function retainDraftsOnSignOut<TDraft>(
  store: RetainedDraftStore<TDraft>,
  retention: SignOutRetentionStorage,
  userId: string,
  now: () => Date = () => new Date(),
): Promise<SignOutRetention> {
  const marker: SignOutRetention = {
    userId,
    retained: await countRetainedDrafts(store, userId),
    signedOutAt: now().toISOString(),
  }

  retention.write(marker)

  return marker
}

export async function restoreDraftsForUser<TDraft>(
  store: RetainedDraftStore<TDraft>,
  userId: string,
): Promise<Array<{ recordId: string; drafts: TDraft[] }>> {
  const restored: Array<{ recordId: string; drafts: TDraft[] }> = []

  for (const recordId of await store.listScopes(userId)) {
    // react-doctor-disable-next-line async-await-in-loop
    const drafts = await store.listDrafts({ userId, recordId })

    if (drafts.length > 0) restored.push({ recordId, drafts })
  }

  return restored
}
