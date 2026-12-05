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

async function inOrder<T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
  index = 0,
  results: R[] = [],
): Promise<R[]> {
  if (index >= items.length) return results

  results.push(await run(items[index]))

  return inOrder(items, run, index + 1, results)
}

export async function countRetainedDrafts<TDraft>(
  store: RetainedDraftStore<TDraft>,
  userId: string,
): Promise<number> {
  const scopes = await store.listScopes(userId)

  const counts = await inOrder(scopes, async (recordId) => {
    const drafts = await store.listDrafts({ userId, recordId })

    return drafts.length
  })

  return counts.reduce((total, count) => total + count, 0)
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
  const scopes = await store.listScopes(userId)

  const restored = await inOrder(scopes, async (recordId) => ({
    recordId,
    drafts: await store.listDrafts({ userId, recordId }),
  }))

  return restored.filter((entry) => entry.drafts.length > 0)
}
