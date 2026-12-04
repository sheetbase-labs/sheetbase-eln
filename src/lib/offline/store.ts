import { z } from 'zod'

export interface OfflineEditScope {
  userId: string
  recordId: string
}

export type OfflineJsonValue =
  | string
  | number
  | boolean
  | null
  | OfflineJsonValue[]
  | { [key: string]: OfflineJsonValue }

const offlineJsonValueSchema: z.ZodType<OfflineJsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(offlineJsonValueSchema),
    z.record(z.string(), offlineJsonValueSchema),
  ]),
)

const offlineEditBaseSchema = z.object({
  id: z.string().min(1),

  sequence: z.number().int().min(1),

  expectedRevision: z.number().int().min(0),

  createdAt: z.string(),
})

export const offlineEditSchema = z.discriminatedUnion('kind', [
  offlineEditBaseSchema.extend({
    kind: z.literal('block_text'),
    blockId: z.string().min(1),
    text: z.string(),
  }),

  offlineEditBaseSchema.extend({
    kind: z.literal('block_payload'),
    blockId: z.string().min(1),
    blockType: z.string().min(1),
    payloadSchemaVersion: z.number().int().min(0),
    payload: z.record(z.string(), offlineJsonValueSchema),
  }),
  offlineEditBaseSchema.extend({
    kind: z.literal('cell'),
    sheetInstanceId: z.string().min(1),
    rowId: z.string().min(1),
    columnId: z.string().min(1),
    value: offlineJsonValueSchema,
  }),
  offlineEditBaseSchema.extend({
    kind: z.literal('row'),
    sheetInstanceId: z.string().min(1),

    rowKey: z.string().min(1).optional(),
    values: z.record(z.string(), offlineJsonValueSchema),
  }),
  offlineEditBaseSchema.extend({
    kind: z.literal('comment'),
    sheetInstanceId: z.string().min(1),
    body: z.string(),
    mentions: z.array(z.string()),
    parentId: z.string().nullable(),
  }),
])

export type OfflineEdit = z.infer<typeof offlineEditSchema>

type DistributiveOmit<T, TKey extends PropertyKey> = T extends unknown
  ? Omit<T, TKey>
  : never

export type OfflineEditDraft = DistributiveOmit<
  OfflineEdit,
  'id' | 'sequence' | 'createdAt'
> & {
  id?: string
  createdAt?: string
}

export interface OfflineEditStore {
  listEdits: (scope: OfflineEditScope) => Promise<OfflineEdit[]>

  putEdit: (
    scope: OfflineEditScope,
    draft: OfflineEditDraft,
  ) => Promise<OfflineEdit>

  removeEdits: (
    scope: OfflineEditScope,
    ids: readonly string[],
  ) => Promise<number>

  clear: (scope: OfflineEditScope) => Promise<void>

  listScopes: (userId: string) => Promise<string[]>
}

export interface OfflineStorage {
  // oxlint-disable-next-line anti-slop/no-unknown-returns
  get: (key: string) => Promise<unknown>

  // oxlint-disable-next-line anti-slop/no-unknown-parameters
  set: (key: string, value: unknown) => Promise<void>
  delete: (key: string) => Promise<void>

  keys?: () => Promise<string[]>
}

const DEFAULT_DATABASE_NAME = 'sheetbase-offline'
const DEFAULT_STORE_NAME = 'edits'

// oxlint-disable-next-line anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns
function cloneJsonValue(value: unknown): unknown {
  if (value === null || value === undefined) return value

  // react-doctor-disable-next-line no-json-parse-stringify-clone
  return JSON.parse(JSON.stringify(value))
}

export function createInMemoryStorage(
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type
  initial?: Record<string, unknown>,
): OfflineStorage {
  const entries = new Map<string, unknown>()

  if (initial) {
    for (const [key, value] of Object.entries(initial)) {
      entries.set(key, cloneJsonValue(value))
    }
  }

  return {
    async get(key) {
      return entries.has(key) ? cloneJsonValue(entries.get(key)) : undefined
    },
    async set(key, value) {
      entries.set(key, cloneJsonValue(value))
    },
    async delete(key) {
      entries.delete(key)
    },
    async keys() {
      return [...entries.keys()]
    },
  }
}

const indexedDbGlobal = globalThis

export function createIndexedDbStorage(
  options: { databaseName?: string; storeName?: string } = {},
): OfflineStorage {
  const databaseName = options.databaseName ?? DEFAULT_DATABASE_NAME
  const storeName = options.storeName ?? DEFAULT_STORE_NAME
  let databasePromise: Promise<IDBDatabase> | null = null

  function openDatabase(): Promise<IDBDatabase> {
    if (databasePromise) return databasePromise
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      const factory = indexedDbGlobal.indexedDB

      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (!factory) {
        reject(new Error('IndexedDB is not available in this environment.'))

        return
      }

      const request = factory.open(databaseName, 1)
      request.onupgradeneeded = () => {
        const database = request.result

        if (!database.objectStoreNames.contains(storeName)) {
          database.createObjectStore(storeName)
        }
      }

      request.onsuccess = () => resolve(request.result)
      request.onerror = () =>
        reject(
          request.error ?? new Error('Failed to open the offline database.'),
        )
      request.onblocked = () =>
        reject(new Error('Opening the offline database was blocked.'))
    })

    return databasePromise
  }

  async function run<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const database = await openDatabase()

    return new Promise<T>((resolve, reject) => {
      let result: T
      let settled = false

      const fail = (error: DOMException | null) => {
        if (settled) return
        settled = true
        reject(
          error instanceof Error
            ? error
            : // oxlint-disable-next-line typescript/no-unnecessary-condition
              new Error(String(error ?? 'Offline database request failed.')),
        )
      }

      const transaction = database.transaction(storeName, mode)
      const request = operation(transaction.objectStore(storeName))
      request.onsuccess = () => {
        result = request.result
      }

      request.onerror = () => fail(request.error)
      transaction.oncomplete = () => {
        if (settled) return
        settled = true
        resolve(result)
      }

      transaction.onerror = () => fail(transaction.error)
      transaction.onabort = () => fail(transaction.error)
    })
  }

  return {
    get: (key) => run<unknown>('readonly', (store) => store.get(key)),
    set: (key, value) =>
      run<IDBValidKey>('readwrite', (store) => store.put(value, key)).then(
        () => undefined,
      ),
    delete: (key) =>
      run<undefined>('readwrite', (store) => store.delete(key)).then(
        () => undefined,
      ),
    keys: () =>
      run<IDBValidKey[]>('readonly', (store) => store.getAllKeys()).then(
        (keys) => keys.map(String),
      ),
  }
}

const OFFLINE_EDITS_KEY_PREFIX = 'sheetbase-offline-edits-v1'

export function offlineEditsKey(scope: OfflineEditScope): string {
  return [
    OFFLINE_EDITS_KEY_PREFIX,
    encodeURIComponent(scope.userId),
    encodeURIComponent(scope.recordId),
  ].join(':')
}

function assertScope(scope: OfflineEditScope): void {
  if (!scope.userId) {
    throw new TypeError('An offline edit scope requires a user id.')
  }

  if (!scope.recordId) {
    throw new TypeError('An offline edit scope requires a record id.')
  }
}

function makeEditId(): string {
  try {
    return globalThis.crypto.randomUUID()
  } catch {
    return `edit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  }
}

function recordIdFromKey(userId: string, key: string): string | null {
  const prefix = `${OFFLINE_EDITS_KEY_PREFIX}:${encodeURIComponent(userId)}:`

  if (!key.startsWith(prefix)) return null

  try {
    return decodeURIComponent(key.slice(prefix.length))
  } catch {
    return null
  }
}

function compareEdits(a: OfflineEdit, b: OfflineEdit): number {
  if (a.sequence !== b.sequence) return a.sequence - b.sequence
  const byTime = a.createdAt.localeCompare(b.createdAt)

  if (byTime !== 0) return byTime

  return a.id.localeCompare(b.id)
}

async function readValidEdits(
  storage: OfflineStorage,
  scope: OfflineEditScope,
): Promise<OfflineEdit[]> {
  const raw = await storage.get(offlineEditsKey(scope))

  if (!Array.isArray(raw)) return []
  const edits: OfflineEdit[] = []

  for (const entry of raw) {
    const parsed = offlineEditSchema.safeParse(entry)

    if (parsed.success) edits.push(parsed.data)
  }

  return edits.sort(compareEdits)
}

export function createOfflineEditStore(
  storage: OfflineStorage,
): OfflineEditStore {
  return {
    async listEdits(scope) {
      assertScope(scope)

      return readValidEdits(storage, scope)
    },

    async putEdit(scope, draft) {
      assertScope(scope)
      const existing = await readValidEdits(storage, scope)

      const sequence =
        existing.reduce(
          (highest, edit) => Math.max(highest, edit.sequence),
          0,
        ) + 1

      const edit = offlineEditSchema.parse({
        ...draft,
        id: draft.id ?? makeEditId(),
        sequence,
        createdAt: draft.createdAt ?? new Date().toISOString(),
      })

      await storage.set(offlineEditsKey(scope), [...existing, edit])

      return edit
    },

    async removeEdits(scope, ids) {
      assertScope(scope)
      const wanted = new Set(ids)

      if (wanted.size === 0) return 0
      const existing = await readValidEdits(storage, scope)
      const remaining = existing.filter((edit) => !wanted.has(edit.id))
      const removed = existing.length - remaining.length

      if (removed === 0) return 0

      if (remaining.length === 0) {
        await storage.delete(offlineEditsKey(scope))
      } else {
        await storage.set(offlineEditsKey(scope), remaining)
      }

      return removed
    },

    async clear(scope) {
      assertScope(scope)
      await storage.delete(offlineEditsKey(scope))
    },

    async listScopes(userId) {
      if (!userId) {
        throw new TypeError('Listing offline edit scopes requires a user id.')
      }

      const enumerate = storage.keys

      if (!enumerate) return []
      const recordIds = new Set<string>()

      for (const key of await enumerate()) {
        const recordId = recordIdFromKey(userId, key)

        if (recordId === null) continue
        recordIds.add(recordId)
      }

      const scopes: string[] = []

      for (const recordId of recordIds) {
        // react-doctor-disable-next-line async-await-in-loop
        const edits = await readValidEdits(storage, { userId, recordId })

        if (edits.length > 0) scopes.push(recordId)
      }

      return scopes.sort()
    },
  }
}
