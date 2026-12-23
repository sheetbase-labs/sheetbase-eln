import { sql } from 'drizzle-orm'
import { z } from 'zod'

import { logger } from '#/lib/logger'
import { runExtensionRecordHook } from './data-runtime.server'
import type { RecordHookInput } from './data-runtime.server'
import { applyFill, mergeFill } from './hook-answers'
import type {
  AfterAnswer,
  BeforeAnswer,
  FieldFill,
  RecordSnapshot,
} from './hook-answers'
import { guardStorageMove, isStorageMove } from './storage-rules.server'
import type { StorageGuardDeps } from './storage-rules.server'
import { describeRecordWrite } from './record-writes'
import type { PlannedWrite } from './record-writes'
import type { ExtensionValue } from './points'
import { resolveRunnerPoints } from './runner-points'
import type { RunnerItem } from './runner-points'
import type {
  ExtensionRecordHookDeclaration,
  RecordHookTiming,
  RecordHookWhen,
} from './data-points'
import type { ExtensionRuntimeDeps } from './runtime.server'
import type {
  ReactionAct,
  ReactionActContext,
  ReactionActOutcome,
  ReactionStoreWrite,
} from './reaction-acts.server'

export type RecordHook = RunnerItem<ExtensionRecordHookDeclaration>

export const PLUGIN_CLIENT_ID = '00000000-0000-4000-8000-0000000000ff'

export interface HookStore {
  raiseFlag: (flag: {
    recordId: string
    hook: Pick<RecordHook, 'extensionKey' | 'extensionName'>
    key: string
    kind: 'flag' | 'sign_off'
    title: string
    message: string
    roles: string[]
    approvals: number
    independent: boolean
    actorUserId: string | null
  }) => Promise<void>
  clearFlag: (args: {
    recordId: string
    extensionKey: string
    key: string
  }) => Promise<void>
  storeSummary: (args: {
    recordId: string
    hook: Pick<RecordHook, 'extensionKey' | 'extensionName' | 'id'>
    summary: string
  }) => Promise<void>
  storeIndex: (args: {
    recordId: string
    extensionKey: string
    index: string
    entries: Array<{ entry: string; body: string; vector?: number[] }>
  }) => Promise<void>
  saveNote: (note: {
    workspaceId: string
    userId: string
    hook: Pick<RecordHook, 'extensionKey' | 'extensionName' | 'id'>
    eventId: string
    recordId: string | null
    title: string
    body: string | null
  }) => Promise<void>

  changeRecord: (args: {
    workspaceId: string
    actorUserId: string
    recordId: string
    set: FieldFill
  }) => Promise<void>

  /** Make a change in the lab as the person, under the agent permissions. */
  act?: (
    context: ReactionActContext,
    act: ReactionAct,
  ) => Promise<ReactionActOutcome>

  /** Keep or remove one value in the plugin's own store. */
  keep?: (
    context: ReactionActContext,
    entry: ReactionStoreWrite,
  ) => Promise<ReactionActOutcome>
}

export interface RecordHookDeps {
  runtime?: ExtensionRuntimeDeps

  hooksFor: (workspaceId: string) => Promise<RecordHook[]>

  loadRecord: (
    token: string,
    recordId: string,
  ) => Promise<RecordSnapshot | null>
  store: HookStore

  mintToken?: (claims: TokenClaims) => Promise<string>

  storage?: StorageGuardDeps

  runHook?: (
    args: RunnerCall,
    deps?: ExtensionRuntimeDeps,
  ) => Promise<BeforeAnswer | AfterAnswer>
}

interface RunnerCall {
  workspaceId: string
  actorUserId: string
  extensionKey: string
  hookId: string
  timing: 'before' | 'after'
  input: RecordHookInput
}

const CACHE_MS = 10_000
const cache = new Map<string, { at: number; hooks: RecordHook[] }>()

export function clearRecordHookCache(): void {
  cache.clear()
}

async function loadHooks(workspaceId: string): Promise<RecordHook[]> {
  const hit = cache.get(workspaceId)

  if (hit && Date.now() - hit.at < CACHE_MS) return hit.hooks

  const [{ db }, { extensions }, { eq }] = await Promise.all([
    import('#/db/client.server'),
    import('#/db/schema'),
    import('drizzle-orm'),
  ])

  const rows = await db
    .select()
    .from(extensions)
    .where(eq(extensions.workspaceId, workspaceId))

  const hooks = resolveRunnerPoints(
    rows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      status: row.status,
      manifest: row.manifest,
      disabled_points: row.disabledPoints,
    })),
  ).data['record-hooks']

  cache.set(workspaceId, { at: Date.now(), hooks })

  return hooks
}

const SNAPSHOT_SELECT =
  'id,identifier,kind,title,status,tags,properties,custom_fields,project_id'

function rpcArgs(args: ExtensionValue): Record<string, z.core.util.JSONType> {
  return z.record(z.string(), z.json()).parse(args)
}

export interface HookStoreDatabase {
  execute: (query: ReturnType<typeof sql>) => Promise<ReadonlyArray<unknown>>
}

export function defaultHookStore(database?: HookStoreDatabase): HookStore {
  const execute = async (query: ReturnType<typeof sql>) => {
    if (database) return database.execute(query)

    const { db } = await import('#/db/client.server')

    return db.execute(query)
  }

  return {
    raiseFlag: async (flag) => {
      await execute(
        sql`SELECT internal.plugin_raise_flag(${flag.recordId}::uuid, ${flag.hook.extensionKey}, ${flag.hook.extensionName},
              ${flag.key}, ${flag.kind}, ${flag.title}, ${flag.message}, ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(flag.roles)}::jsonb)), ${flag.approvals},
              ${flag.independent}, ${flag.actorUserId})`,
      )
    },
    clearFlag: async (args) => {
      await execute(
        sql`SELECT internal.plugin_clear_flag(${args.recordId}::uuid, ${args.extensionKey}, ${args.key})`,
      )
    },
    storeSummary: async (args) => {
      await execute(
        sql`SELECT internal.plugin_store_summary(${args.recordId}::uuid, ${args.hook.extensionKey},
              ${args.hook.extensionName}, ${args.hook.id}, ${args.summary})`,
      )
    },
    storeIndex: async (args) => {
      await execute(
        sql`SELECT internal.plugin_store_index(${args.recordId}::uuid, ${args.extensionKey}, ${args.index},
              ${JSON.stringify(args.entries)}::jsonb)`,
      )
    },
    saveNote: async (note) => {
      await execute(
        sql`INSERT INTO api.plugin_notes
              (workspace_id, user_id, extension_key, extension_name, hook_id, event_id, title, body, record_id)
            VALUES (${note.workspaceId}::uuid, ${note.userId}, ${note.hook.extensionKey}, ${note.hook.extensionName},
                    ${note.hook.id}, ${note.eventId}::uuid, ${note.title}, ${note.body}, ${note.recordId}::uuid)
            ON CONFLICT DO NOTHING`,
      )
    },
    act: async (context, act) =>
      (await import('./reaction-acts.server')).performReactionAct(context, act),
    keep: async (context, entry) =>
      (await import('./reaction-acts.server')).performReactionStoreWrite(
        context,
        entry,
      ),
    changeRecord: async (args) => {
      const [
        { env },
        { mintPostgrestToken },
        { postgrestRpc, postgrestPatch, postgrestSelect },
      ] = await Promise.all([
        import('#/env.server'),
        import('#/lib/postgrest-token'),
        import('#/lib/request-auth'),
      ])

      const token = await mintPostgrestToken(env.PGRST_JWT_SECRET, {
        userId: args.actorUserId,
        workspaceId: args.workspaceId,
        sessionId: 'plugin-hook',
        clientId: PLUGIN_CLIENT_ID,
        ttlSeconds: 60,
      })

      const found = await postgrestSelect<
        Array<{ metadata_version: number; properties: unknown; tags: string[] }>
      >(
        'records',
        `id=eq.${args.recordId}&select=metadata_version,properties,tags`,
        token,
      )

      const row = Array.isArray(found.body) ? found.body[0] : undefined

      if (found.status >= 400 || !row)
        throw new Error('That record is not there, or you can’t change it.')
      let version = row.metadata_version

      if (args.set.custom_fields) {
        const done = await postgrestRpc<{ metadata_version: number }>(
          'update_record_custom_fields',
          rpcArgs({
            p_record_id: args.recordId,
            p_expected_metadata_version: version,
            p_values: args.set.custom_fields,
          }),
          token,
        )

        if (done.status >= 400)
          throw new Error(describeFailure(done.body, 'custom fields'))

        const reply = metadataVersionReplySchema.safeParse(done.body)

        version = reply.success ? reply.data.metadata_version : version + 1
      }

      if (args.set.properties || args.set.tags) {
        const done = await postgrestPatch(
          'records',
          `id=eq.${args.recordId}&metadata_version=eq.${version}`,
          rpcArgs({
            properties: args.set.properties
              ? {
                  ...(isObject(row.properties) ? row.properties : undefined),
                  ...args.set.properties,
                }
              : undefined,
            tags: args.set.tags,
            metadata_version: version + 1,
          }),
          token,
        )

        if (done.status >= 400)
          throw new Error(describeFailure(done.body, 'properties or tags'))
      }
    },
  }
}

const jsonValueSchema = z.json()

type JsonValue = z.output<typeof jsonValueSchema>

const jsonObjectSchema = z.record(z.string(), jsonValueSchema)

type JsonObject = z.output<typeof jsonObjectSchema>

function isObject(value: unknown): value is JsonObject {
  return jsonObjectSchema.safeParse(value).success
}

const metadataVersionReplySchema = z.object({ metadata_version: z.number() })

const failureBodySchema = z.object({
  message: z.string().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
})

function describeFailure(body: ExtensionValue, what: string): string {
  const refusal = failureBodySchema.safeParse(body)

  const message = refusal.success
    ? (refusal.data.message ?? refusal.data.error?.message)
    : undefined

  return message ?? `The ${what} could not be changed.`
}

export function defaultRecordHookDeps(): RecordHookDeps {
  return {
    hooksFor: loadHooks,
    loadRecord: async (token, recordId) => {
      const { postgrestSelect } = await import('#/lib/request-auth')

      const found = await postgrestSelect<RecordSnapshot[]>(
        'records',
        `id=eq.${recordId}&select=${SNAPSHOT_SELECT}`,
        token,
      )

      return Array.isArray(found.body) && found.body[0] ? found.body[0] : null
    },
    store: defaultHookStore(),
  }
}

export function matchHooks(
  hooks: readonly RecordHook[],
  timing: RecordHookTiming,
  whens: readonly RecordHookWhen[],
  record: Pick<RecordSnapshot, 'kind' | 'status'>,
): Array<{ hook: RecordHook; when: RecordHookWhen }> {
  const out: Array<{ hook: RecordHook; when: RecordHookWhen }> = []

  for (const hook of hooks) {
    const d = hook.declaration

    if (d.timing !== timing) continue

    const kinds = d.kinds ? new Set(d.kinds) : null

    if (kinds && !kinds.has(record.kind)) continue

    const whenSet = new Set(d.when)
    const statuses = d.statuses ? new Set(d.statuses) : null

    const when = whens.find((candidate) => {
      if (!whenSet.has(candidate)) return false

      if (candidate === 'status-changed' && statuses)
        return statuses.has(record.status)

      return true
    })

    if (when) out.push({ hook, when })
  }

  return out
}

export interface WriteGuardInput {
  method: string
  kind: 'table' | 'rpc'
  resource: string
  query: string
  body: string | undefined

  token: string
}

export type WriteGuardResult =
  | { kind: 'pass'; body: string | undefined; warnings: string[] }
  | {
      kind: 'refused'
      message: string
      plugin: string
      hook: string
    }

interface TokenClaims {
  workspaceId: string
  actorUserId: string
}

export function claimsOf(token: string): TokenClaims | null {
  const part = token.split('.')[1]

  if (!part) return null

  try {
    const claims = tokenClaimsSchema.safeParse(
      JSON.parse(
        Buffer.from(
          part.replace(/-/g, '+').replace(/_/g, '/'),
          'base64',
        ).toString('utf8'),
      ),
    )

    if (!claims.success) return null

    return {
      workspaceId: claims.data.workspace_id,
      actorUserId: claims.data.sub,
    }
  } catch {
    return null
  }
}

const passThrough = (
  body: string | undefined,
): Extract<WriteGuardResult, { kind: 'pass' }> => ({
  kind: 'pass',
  body,
  warnings: [],
})

export async function guardRecordWrite(
  input: WriteGuardInput,
  deps: RecordHookDeps = defaultRecordHookDeps(),
): Promise<WriteGuardResult> {
  const method = input.method.toUpperCase()

  if (method === 'GET' || method === 'HEAD' || method === 'DELETE')
    return passThrough(input.body)

  if (input.kind === 'rpc' && isStorageMove(input.resource)) {
    const claimed = claimsOf(input.token)

    const moved = claimed
      ? await guardStorageMove(input, claimed, deps.storage)
      : null

    if (moved?.kind === 'refused') return moved

    return { ...passThrough(input.body), warnings: moved?.warnings ?? [] }
  }

  const planned = describeRecordWrite({
    method,
    kind: input.kind,
    resource: input.resource,
    query: input.query,
    body: input.body,
  })

  if (!planned) return passThrough(input.body)
  const claims = claimsOf(input.token)

  if (!claims) return passThrough(input.body)

  let hooks: RecordHook[]

  try {
    hooks = (await deps.hooksFor(claims.workspaceId)).filter(
      (hook) => hook.declaration.timing === 'before',
    )
  } catch (error) {
    logger.warn('plugin hooks could not be looked up', {
      error: error instanceof Error ? error.message : String(error),
    })

    return passThrough(input.body)
  }

  if (hooks.length === 0) return passThrough(input.body)

  const warnings: string[] = []
  const fills: Array<FieldFill | undefined> = planned.map(() => undefined)

  for (const [index, plan] of planned.entries()) {
    let previous: RecordSnapshot | null = null

    if (plan.recordId) {
      try {
        previous = await deps.loadRecord(input.token, plan.recordId)
      } catch {
        previous = null
      }

      if (!previous) continue
    }

    let { record, changed } = plan.after(previous)
    const changedFields = new Set(changed)

    for (const { hook, when } of matchHooks(
      hooks,
      'before',
      plan.whens,
      record,
    )) {
      const answer = await runBefore(
        deps,
        claims,
        hook,
        {
          when,
          record,
          previous,
          changed,
          changes: {},
          file: null,
        },
        warnings,
      )

      if (!answer) continue

      if (answer.refuse)
        return {
          kind: 'refused',
          message: answer.refuse,
          plugin: hook.extensionName,
          hook: hook.declaration.title,
        }

      if (answer.warn) warnings.push(`${hook.extensionName}: ${answer.warn}`)

      if (answer.set) {
        fills[index] = mergeFill(fills[index], answer.set)
        record = applyFill(record, answer.set)

        for (const field of Object.keys(answer.set)) changedFields.add(field)
        changed = [...changedFields]
      }
    }
  }

  if (fills.every((fill) => !fill))
    return { ...passThrough(input.body), warnings }

  return {
    kind: 'pass',
    body: withFills(input.body, planned, fills, warnings),
    warnings,
  }
}

function withFills(
  body: string | undefined,
  planned: PlannedWrite[],
  fills: Array<FieldFill | undefined>,
  warnings: string[],
): string | undefined {
  const parsed = planned.map((plan, index) => {
    const fill = fills[index]

    if (!fill) return undefined
    const next = plan.withFill(fill)

    if (next === null)
      warnings.push(
        'A plugin tried to fill in fields on a change that has nowhere to put them.',
      )

    return next
  })

  if (parsed.every((entry) => entry === undefined || entry === null))
    return body

  if (body !== undefined && body.trimStart().startsWith('[')) {
    const rows: unknown[] = JSON.parse(body)

    return JSON.stringify(
      rows.map((row, index) => {
        const filled = parsed[index]

        return filled ? JSON.parse(filled) : row
      }),
    )
  }

  return parsed[0] ?? body
}

async function runBefore(
  deps: RecordHookDeps,
  claims: TokenClaims,
  hook: RecordHook,
  input: RecordHookInput,
  warnings: string[],
): Promise<BeforeAnswer | null> {
  try {
    const answer = await (deps.runHook ?? runExtensionRecordHook)(
      {
        workspaceId: claims.workspaceId,
        actorUserId: claims.actorUserId,
        extensionKey: hook.extensionKey,
        hookId: hook.id,
        timing: 'before',
        input,
      },
      deps.runtime,
    )

    // SAFETY: the runner was asked for the before moment and returns that answer.
    return answer as BeforeAnswer
  } catch (error) {
    logger.warn('plugin hook failed before a save', {
      plugin: hook.extensionKey,
      hook: hook.id,
      error: error instanceof Error ? error.message : String(error),
    })
    warnings.push(`${hook.extensionName} could not check this.`)

    return null
  }
}

export interface UploadHookInput {
  workspaceId: string
  actorUserId: string

  record: RecordSnapshot
  file: {
    name: string
    media_type: string
    byte_size: number
    checksum: string | null
  }

  readContent: () => Promise<Uint8Array>
  timing: RecordHookTiming
}

export type UploadHookResult =
  | { kind: 'pass'; warnings: string[]; answers: AfterAnswer[] }
  | { kind: 'refused'; message: string; plugin: string; hook: string }

export async function runUploadHooks(
  input: UploadHookInput,
  deps: RecordHookDeps = defaultRecordHookDeps(),
): Promise<UploadHookResult> {
  const warnings: string[] = []
  const answers: AfterAnswer[] = []

  const claims = {
    workspaceId: input.workspaceId,
    actorUserId: input.actorUserId,
  }

  let hooks: RecordHook[]

  try {
    hooks = await deps.hooksFor(input.workspaceId)
  } catch {
    return { kind: 'pass', warnings, answers }
  }

  const matched = matchHooks(hooks, input.timing, ['uploaded'], input.record)

  if (matched.length === 0) return { kind: 'pass', warnings, answers }
  let bytes: Uint8Array | null = null

  for (const { hook, when } of matched) {
    const wants = hook.declaration.file
    let content: string | undefined

    if (wants) {
      try {
        bytes ??= await input.readContent()
        content =
          wants === 'base64'
            ? Buffer.from(bytes).toString('base64')
            : new TextDecoder('utf-8', { fatal: false }).decode(bytes)
      } catch {
        warnings.push(`${hook.extensionName} could not read the file.`)
        continue
      }
    }

    const file: NonNullable<RecordHookInput['file']> = { ...input.file }

    if (wants) {
      file.content = content
      file.encoding = wants
    }

    const hookInput: RecordHookInput = {
      when,
      record: input.record,
      previous: null,
      changed: [],
      changes: {},
      file,
    }

    if (input.timing === 'before') {
      const answer = await runBefore(deps, claims, hook, hookInput, warnings)

      if (!answer) continue

      if (answer.refuse)
        return {
          kind: 'refused',
          message: answer.refuse,
          plugin: hook.extensionName,
          hook: hook.declaration.title,
        }

      if (answer.warn) warnings.push(`${hook.extensionName}: ${answer.warn}`)
    } else {
      const answer = await runAfter(deps, claims, hook, hookInput)

      if (answer) {
        answers.push(answer)
        await applyHookAnswer(
          deps.store,
          {
            workspaceId: input.workspaceId,
            actorUserId: input.actorUserId,
            recordId: input.record.id,
            eventId: null,
            point: 'record-hooks',
            hook,
          },
          answer,
        )
      }
    }
  }

  return { kind: 'pass', warnings, answers }
}

async function runAfter(
  deps: RecordHookDeps,
  claims: TokenClaims,
  hook: RecordHook,
  input: RecordHookInput,
): Promise<AfterAnswer | null> {
  try {
    const answer = await (deps.runHook ?? runExtensionRecordHook)(
      {
        workspaceId: claims.workspaceId,
        actorUserId: claims.actorUserId,
        extensionKey: hook.extensionKey,
        hookId: hook.id,
        timing: 'after',
        input,
        host: async (calls) =>
          (await import('./hook-host.server')).reactionReadHost({
            workspaceId: claims.workspaceId,
            actorUserId: claims.actorUserId,
            extensionKey: hook.extensionKey,
            point: 'record-hooks',
          })(calls),
      },
      deps.runtime,
    )

    // SAFETY: the runner was asked for the after moment and returns that answer.
    return answer as AfterAnswer
  } catch (error) {
    logger.warn('plugin hook failed after a save', {
      plugin: hook.extensionKey,
      hook: hook.id,
      error: error instanceof Error ? error.message : String(error),
    })

    return null
  }
}

export interface ChangeEventLike {
  id: string
  workspaceId: string
  actorUserId: string | null
  clientId: string | null
  entityType: string
  entityUuid: string
  operation: string
  recordId: string | null
  payload: unknown
}

const recordChangesSchema = z.record(
  z.string(),
  z.object({ from: z.unknown(), to: z.unknown() }),
)

function textOrEmpty(value: JsonValue | undefined): string {
  const text = z.string().safeParse(value)

  return text.success ? text.data : ''
}

const tokenClaimsSchema = z.object({
  workspace_id: z.string(),
  sub: z.string(),
})

export function whensOfEvent(event: ChangeEventLike): {
  whens: RecordHookWhen[]
  kind: string
  status: string
  changes: Record<string, { from: unknown; to: unknown }>
} | null {
  if (event.entityType !== 'record') return null
  const payload = isObject(event.payload) ? event.payload : {}
  const recorded = recordChangesSchema.safeParse(payload.changes)

  const changes = recorded.success ? recorded.data : {}
  const kind = textOrEmpty(payload.kind)
  const status = textOrEmpty(payload.status)

  if (event.operation === 'create')
    return { whens: ['created'], kind, status, changes }

  if (event.operation === 'update') {
    const whens: RecordHookWhen[] =
      'status' in changes ? ['status-changed', 'edited'] : ['edited']

    return { whens, kind, status, changes }
  }

  return null
}

export async function runAfterRecordHooksForEvent(
  event: ChangeEventLike,
  deps: RecordHookDeps = defaultRecordHookDeps(),
): Promise<number> {
  if (event.clientId === PLUGIN_CLIENT_ID) return 0
  const meaning = whensOfEvent(event)

  if (!meaning || !event.actorUserId) return 0

  try {
    const hooks = (await deps.hooksFor(event.workspaceId)).filter(
      (hook) => hook.declaration.timing === 'after',
    )

    if (hooks.length === 0) return 0

    const claims = {
      workspaceId: event.workspaceId,
      actorUserId: event.actorUserId,
    }

    let record: RecordSnapshot | null = null
    let ran = 0
    let { kind, status } = meaning

    if (!kind) {
      record = await loadAsActor(deps, claims, event.entityUuid)

      if (!record) return 0
      kind = record.kind
      status ||= record.status
    }

    for (const { hook, when } of matchHooks(hooks, 'after', meaning.whens, {
      kind,
      status,
    })) {
      if (!record) {
        record = await loadAsActor(deps, claims, event.entityUuid)

        if (!record) return ran
      }

      const answer = await runAfter(deps, claims, hook, {
        when,
        record,
        previous: null,
        changed: Object.keys(meaning.changes),
        changes: meaning.changes,
        file: null,
      })

      if (!answer) continue
      ran += 1
      await applyHookAnswer(
        deps.store,
        {
          workspaceId: event.workspaceId,
          actorUserId: event.actorUserId,
          recordId: event.entityUuid,
          eventId: event.id,
          point: 'record-hooks',
          hook,
        },
        answer,
      )
    }

    return ran
  } catch (error) {
    logger.warn('plugin hooks could not run after a save', {
      error: error instanceof Error ? error.message : String(error),
    })

    return 0
  }
}

async function mintActorToken(claims: TokenClaims): Promise<string> {
  const [{ env }, { mintPostgrestToken }] = await Promise.all([
    import('#/env.server'),
    import('#/lib/postgrest-token'),
  ])

  return mintPostgrestToken(env.PGRST_JWT_SECRET, {
    userId: claims.actorUserId,
    workspaceId: claims.workspaceId,
    sessionId: 'plugin-hook',
    clientId: PLUGIN_CLIENT_ID,
    ttlSeconds: 60,
  })
}

async function loadAsActor(
  deps: RecordHookDeps,
  claims: TokenClaims,
  recordId: string,
): Promise<RecordSnapshot | null> {
  const token = deps.mintToken
    ? await deps.mintToken(claims)
    : await mintActorToken(claims)

  return deps.loadRecord(token, recordId)
}

export interface AnswerContext {
  workspaceId: string

  actorUserId: string | null

  recordId: string | null

  eventId: string | null

  /** Which kind of hook answered. Defaults to an event hook. */
  point?: 'event-hooks' | 'record-hooks'
  hook:
    | Pick<RecordHook, 'extensionKey' | 'extensionName' | 'id' | 'declaration'>
    | {
        extensionKey: string
        extensionName: string
        id: string
        declaration?: unknown
      }
}

export interface AnswerOutcome {
  done: string[]
  problems: string[]
}

export async function applyHookAnswer(
  store: HookStore,
  ctx: AnswerContext,
  answer: AfterAnswer,
): Promise<AnswerOutcome> {
  const outcome: AnswerOutcome = { done: [], problems: [] }

  const step = async (label: string, work: () => Promise<void>) => {
    try {
      await work()
      outcome.done.push(label)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      outcome.problems.push(`${label}: ${message}`)
      logger.warn('plugin answer step failed', {
        plugin: ctx.hook.extensionKey,
        hook: ctx.hook.id,
        step: label,
        error: message,
      })
    }
  }

  const hook = {
    extensionKey: ctx.hook.extensionKey,
    extensionName: ctx.hook.extensionName,
    id: ctx.hook.id,
  }

  if (answer.summary !== undefined && ctx.recordId) {
    const recordId = ctx.recordId
    await step('summary', () =>
      store.storeSummary({ recordId, hook, summary: answer.summary ?? '' }),
    )
  }

  if (answer.index?.length && ctx.recordId) {
    const recordId = ctx.recordId

    const byIndex = new Map<
      string,
      Array<{ entry: string; body: string; vector?: number[] }>
    >()

    for (const item of answer.index) {
      const list = byIndex.get(item.index) ?? []
      list.push({
        entry: item.entry ?? 'main',
        body: item.text ?? '',

        vector: item.vector,
      })
      byIndex.set(item.index, list)
    }

    await [...byIndex].reduce(
      (previous, [index, entries]) =>
        previous.then(() =>
          step(`index ${index}`, () =>
            store.storeIndex({
              recordId,
              extensionKey: hook.extensionKey,
              index,
              entries,
            }),
          ),
        ),
      Promise.resolve(),
    )
  }

  if (ctx.recordId) {
    const recordId = ctx.recordId

    await (answer.flags ?? []).reduce(
      (previous, flag) =>
        previous.then(() =>
          step(`flag ${flag.key}`, () =>
            store.raiseFlag({
              recordId,
              hook,
              key: flag.key,
              kind: 'flag',
              title: flag.title,
              message: flag.message ?? '',
              roles: [],
              approvals: 1,
              independent: true,
              actorUserId: ctx.actorUserId,
            }),
          ),
        ),
      Promise.resolve(),
    )

    await (answer.sign_off ?? []).reduce(
      (previous, request) =>
        previous.then(() =>
          step(`sign-off ${request.key}`, () =>
            store.raiseFlag({
              recordId,
              hook,
              key: request.key,
              kind: 'sign_off',
              title: request.title,
              message: request.message ?? '',
              roles: request.roles,
              approvals: request.approvals ?? 1,
              independent: request.independent ?? true,
              actorUserId: ctx.actorUserId,
            }),
          ),
        ),
      Promise.resolve(),
    )

    await (answer.clear ?? []).reduce(
      (previous, key) =>
        previous.then(() =>
          step(`clear ${key}`, () =>
            store.clearFlag({ recordId, extensionKey: hook.extensionKey, key }),
          ),
        ),
      Promise.resolve(),
    )
  }

  await (answer.changes ?? []).reduce(
    (previous, change) =>
      previous.then(async () => {
        const target = change.record ?? ctx.recordId

        if (!target || !ctx.actorUserId) {
          outcome.problems.push(
            'changes: there is no person to make the change as, or no record to change',
          )

          return
        }

        const actorUserId = ctx.actorUserId

        await step(`change ${target}`, () =>
          store.changeRecord({
            workspaceId: ctx.workspaceId,
            actorUserId,
            recordId: target,
            set: change.set,
          }),
        )
      }),
    Promise.resolve(),
  )

  if (answer.notes?.length && ctx.actorUserId && ctx.eventId) {
    const userId = ctx.actorUserId
    const eventId = ctx.eventId

    await answer.notes.reduce(
      (previous, note) =>
        previous.then(() =>
          step(`note ${note.title}`, () =>
            store.saveNote({
              workspaceId: ctx.workspaceId,
              userId,
              hook,
              eventId,
              recordId: ctx.recordId,
              title: note.title,
              body: note.body ?? null,
            }),
          ),
        ),
      Promise.resolve(),
    )
  }

  const reaction: ReactionActContext = {
    workspaceId: ctx.workspaceId,
    actorUserId: ctx.actorUserId,
    eventId: ctx.eventId,
    hook: { extensionKey: hook.extensionKey, id: hook.id },
    point: ctx.point ?? 'event-hooks',
  }

  await (answer.store ?? []).reduce(
    (previous, entry) =>
      previous.then(() =>
        step(`store ${entry.key}`, async () => {
          if (!store.keep) throw new Error('This reaction can’t keep data.')
          const done = await store.keep(reaction, entry)

          if (done.status === 'refused') throw new Error(done.message)
        }),
      ),
    Promise.resolve(),
  )

  await (answer.acts ?? []).reduce(
    (previous, act) =>
      previous.then(() =>
        step(`act ${act.key}`, async () => {
          if (!store.act) throw new Error('This reaction can’t make changes.')
          const done = await store.act(reaction, act)

          // Waiting for a person is not a failure: it is the answer Ask gives.
          if (done.status === 'refused') throw new Error(done.message)
        }),
      ),
    Promise.resolve(),
  )

  return outcome
}
