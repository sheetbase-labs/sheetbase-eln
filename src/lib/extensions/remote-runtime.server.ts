import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'

import { z } from 'zod'

import type { PythonInputRow, PythonInputRows } from '../pipeline-python.server'
import { pythonResultRowsSchema } from '../pipelines/python'
import type { PythonContract, PythonResultRow } from '../pipelines/python'

import {
  ConnectorEndpointError,
  safeOutboundFetch,
} from '../connectors/enterprise/host-policy.server'
import { openSecret, sealSecret, secretKey } from '../connector-secrets.server'
import {
  REMOTE_BREAKER_FAILURES,
  REMOTE_BREAKER_SECONDS,
  REMOTE_HEADERS,
  REMOTE_PROTOCOL,
  REMOTE_SIGNATURE_WINDOW_SECONDS,
  remoteAddressProblem,
} from './remote-config'

/**
 * Calls a plugin that runs at an address outside Sheetbase.
 *
 * What goes over the wire (one POST per call, JSON in, JSON out):
 *
 *   headers  x-sheetbase-timestamp  unix seconds
 *            x-sheetbase-nonce      random, used once
 *            x-sheetbase-signature  v1=<hex HMAC-SHA256 of the canonical text>
 *            x-sheetbase-plugin     the plugin's key in this workspace
 *            x-sheetbase-workspace  the workspace id
 *   canonical text = "v1\n<timestamp>\n<nonce>\nPOST\n<path>\n<sha256 hex of the body>"
 *   body     { protocol, plugin, workspace, kind, entry, input, inputs, ... }
 *   answer   { rows: [ {...} ], logs?: [ "..." ] }
 *
 * The receiver rejects a timestamp more than five minutes off and a nonce it
 * has seen, so a copied request cannot be played again.
 */

export type RemoteKind =
  | 'operation'
  | 'analysis'
  | 'screen'
  | 'column'
  | 'action'
  | 'step'
  | 'rows'
  | 'file-rows'
  | 'file-value'
  | 'export'
  | 'check'

export class RemoteCallError extends Error {
  readonly code:
    | 'remote_unavailable'
    | 'remote_rejected'
    | 'remote_refused'
    | 'remote_refused_address'
    | 'remote_bad_answer'
    | 'remote_too_large'
  constructor(code: RemoteCallError['code'], message: string) {
    super(message)
    this.name = 'RemoteCallError'
    this.code = code
  }
}

export interface RemoteTarget {
  url: string
  /** The signing key, in the clear. */
  secret: string
  allowPrivate: boolean
}

export interface RemoteJob {
  plugin: string
  workspaceId: string
  kind: RemoteKind
  entry: string
  input: PythonInputRow
  inputs: Record<string, PythonInputRows>
  encoding?: string
  contract?: PythonContract
}

export interface RemoteResult {
  rows: PythonResultRow[]
  logs: string[]
}

export interface RemoteLimits {
  timeoutMs: number
  maxBytes: number
  maxRows: number
}

export function generateRemoteSecret(): string {
  return `sbsk_${randomBytes(32).toString('base64url')}`
}

export function sealRemoteSecret(secret: string): string {
  return sealSecret(secret, secretKey())
}

export function openRemoteSecret(sealed: string): string | null {
  try {
    return openSecret(sealed, secretKey())
  } catch {
    return null
  }
}

const sha256 = (text: string | Buffer) =>
  createHash('sha256').update(text).digest('hex')

export function canonicalText(parts: {
  timestamp: string
  nonce: string
  path: string
  body: string
}): string {
  return `v1\n${parts.timestamp}\n${parts.nonce}\nPOST\n${parts.path}\n${sha256(parts.body)}`
}

export function signRemoteRequest(input: {
  secret: string
  path: string
  body: string
  plugin: string
  workspaceId: string
  now?: number
  nonce?: string
}) {
  const timestamp = String(Math.floor((input.now ?? Date.now()) / 1000))
  const nonce = input.nonce ?? randomBytes(16).toString('hex')

  const signature = createHmac('sha256', input.secret)
    .update(
      canonicalText({ timestamp, nonce, path: input.path, body: input.body }),
    )
    .digest('hex')

  return {
    'content-type': 'application/json',
    [REMOTE_HEADERS.protocol]: String(REMOTE_PROTOCOL),
    [REMOTE_HEADERS.timestamp]: timestamp,
    [REMOTE_HEADERS.nonce]: nonce,
    [REMOTE_HEADERS.signature]: `v1=${signature}`,
    [REMOTE_HEADERS.plugin]: input.plugin,
    [REMOTE_HEADERS.workspace]: input.workspaceId,
  }
}

/** What a receiver does, kept here so the app's own tests and examples use the same rule. */
export function verifyRemoteRequest(input: {
  secret: string
  path: string
  body: string
  headers: Record<string, string | undefined>
  now?: number
  seenNonce?: (nonce: string) => boolean
}): { ok: true } | { ok: false; reason: string } {
  const timestamp = input.headers[REMOTE_HEADERS.timestamp]
  const nonce = input.headers[REMOTE_HEADERS.nonce]
  const given = input.headers[REMOTE_HEADERS.signature]

  if (!timestamp || !nonce || !given?.startsWith('v1='))
    return { ok: false, reason: 'missing signature headers' }
  const seconds = Number(timestamp)
  const now = Math.floor((input.now ?? Date.now()) / 1000)

  if (
    !Number.isInteger(seconds) ||
    Math.abs(now - seconds) > REMOTE_SIGNATURE_WINDOW_SECONDS
  )
    return { ok: false, reason: 'timestamp outside the window' }

  const expected = createHmac('sha256', input.secret)
    .update(
      canonicalText({ timestamp, nonce, path: input.path, body: input.body }),
    )
    .digest('hex')

  const a = Buffer.from(expected)
  const b = Buffer.from(given.slice(3))

  if (a.length !== b.length || !timingSafeEqual(a, b))
    return { ok: false, reason: 'bad signature' }

  if (input.seenNonce?.(nonce))
    return { ok: false, reason: 'nonce already used' }

  return { ok: true }
}

// A failing address is skipped for a short while, so a plugin that is down
// answers at once instead of making everyone wait out the time limit.
interface Breaker {
  failures: number
  openUntil: number
}

const breakers = new Map<string, Breaker>()

export function resetRemoteBreakers(): void {
  breakers.clear()
}

function breakerKey(job: RemoteJob): string {
  return `${job.workspaceId}:${job.plugin}`
}

function noteResult(job: RemoteJob, ok: boolean, now: number): void {
  const key = breakerKey(job)

  if (ok) {
    breakers.delete(key)

    return
  }

  const state = breakers.get(key) ?? { failures: 0, openUntil: 0 }
  state.failures += 1

  if (state.failures >= REMOTE_BREAKER_FAILURES)
    state.openUntil = now + REMOTE_BREAKER_SECONDS * 1000
  breakers.set(key, state)
}

const answerSchema = z.looseObject({
  rows: pythonResultRowsSchema,
  logs: z.array(z.string()).optional(),
})

const errorSchema = z.looseObject({
  error: z.union([
    z.string(),
    z
      .looseObject({ message: z.string().optional() })
      .transform((value) => value.message ?? ''),
  ]),
})

async function readAnswer(response: Response): Promise<z.core.util.JSONType> {
  const text = await response.text().catch(() => '')

  try {
    return text ? z.json().parse(JSON.parse(text)) : null
  } catch {
    return null
  }
}

function errorText(body: z.core.util.JSONType): string | null {
  const parsed = errorSchema.safeParse(body)

  if (!parsed.success) return null
  const { error } = parsed.data
  const text = error

  return text ? text.slice(0, 500) : null
}

export interface RemoteDeps {
  fetch: typeof safeOutboundFetch
  now: () => number
}

const defaultRemoteDeps: RemoteDeps = {
  fetch: safeOutboundFetch,
  now: () => Date.now(),
}

export async function callRemote(
  target: RemoteTarget,
  job: RemoteJob,
  limits: RemoteLimits,
  deps: RemoteDeps = defaultRemoteDeps,
): Promise<RemoteResult> {
  const now = deps.now()
  const state = breakers.get(breakerKey(job))

  if (state && state.openUntil > now)
    throw new RemoteCallError(
      'remote_unavailable',
      `This plugin’s address isn’t answering, so Sheetbase is not asking it for another ${Math.max(1, Math.ceil((state.openUntil - now) / 1000))} seconds. An administrator can see the address in Settings › Workspace › Plugins.`,
    )

  const problem = remoteAddressProblem(target.url)

  if (problem)
    throw new RemoteCallError(
      'remote_refused_address',
      `This plugin’s address can’t be used: ${problem}.`,
    )

  const body = JSON.stringify({
    protocol: REMOTE_PROTOCOL,
    plugin: job.plugin,
    workspace: job.workspaceId,
    kind: job.kind,
    entry: job.entry,
    input: job.input,
    inputs: job.inputs,
    ...(job.encoding !== undefined && { encoding: job.encoding }),
    ...(job.contract !== undefined && { contract: job.contract }),
  })

  if (Buffer.byteLength(body) > limits.maxBytes)
    throw new RemoteCallError(
      'remote_too_large',
      'That is more data than this plugin is set up to take. An administrator can raise this in Settings › Workspace › Plugins.',
    )

  const path = new URL(target.url).pathname || '/'

  const headers = signRemoteRequest({
    secret: target.secret,
    path,
    body,
    plugin: job.plugin,
    workspaceId: job.workspaceId,
    now,
  })

  let response: Response

  try {
    response = await deps.fetch(target.url, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(limits.timeoutMs),
      allowPrivate: target.allowPrivate,
      maxResponseBytes: limits.maxBytes,
    })
  } catch (error) {
    if (error instanceof ConnectorEndpointError) {
      // A refused address is the administrator's setting, not a sick service.
      if (/exceeds \d+ bytes/.test(error.message))
        throw new RemoteCallError(
          'remote_too_large',
          'The plugin answered with more data than this plugin is set up to take.',
        )

      throw new RemoteCallError(
        'remote_refused_address',
        /private/.test(error.message)
          ? 'This plugin’s address is on a private network. An administrator can allow that in Settings › Workspace › Plugins.'
          : `This plugin’s address was refused: ${error.message}`,
      )
    }

    noteResult(job, false, deps.now())

    const timedOut =
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError')

    throw new RemoteCallError(
      'remote_unavailable',
      timedOut
        ? `This plugin’s address didn’t answer within ${Math.round(limits.timeoutMs / 1000)} seconds. Nothing else is held up; try again, or an administrator can raise the time in Settings › Workspace › Plugins.`
        : 'This plugin’s address couldn’t be reached. Check that the service is running.',
    )
  }

  const answer = await readAnswer(response)

  if (response.status === 401 || response.status === 403) {
    noteResult(job, false, deps.now())
    throw new RemoteCallError(
      'remote_rejected',
      'This plugin’s address refused the signed request. Its signing key may be out of date: an administrator can make a new one in Settings › Workspace › Plugins.',
    )
  }

  if (response.status === 422 || response.status === 400) {
    // The plugin ran and said no: a refusal, not a failing service.
    noteResult(job, true, deps.now())
    throw new RemoteCallError(
      'remote_refused',
      errorText(answer) ?? 'The plugin refused that.',
    )
  }

  if (!response.ok) {
    noteResult(job, false, deps.now())
    throw new RemoteCallError(
      'remote_unavailable',
      `This plugin’s address answered with an error (${response.status}). ${errorText(answer) ?? ''}`.trim(),
    )
  }

  const checked = answerSchema.safeParse(answer)

  if (!checked.success) {
    noteResult(job, false, deps.now())
    throw new RemoteCallError(
      'remote_bad_answer',
      'This plugin’s address answered, but not in the shape Sheetbase expects: a JSON object with a list called rows.',
    )
  }

  if (checked.data.rows.length > limits.maxRows)
    throw new RemoteCallError(
      'remote_too_large',
      'The plugin answered with more rows than this plugin is set up to take.',
    )

  noteResult(job, true, deps.now())

  return {
    rows: checked.data.rows,
    logs: (checked.data.logs ?? []).slice(0, 200),
  }
}

export interface RemoteStored {
  url: string | null
  sealedSecret: string | null
  allowPrivate: boolean
}

/**
 * What to keep when a package is installed or updated. A plugin that stays at
 * the same place keeps its key and the administrator's private-network choice.
 * One that moves to another address gets a new key and starts refused again, so
 * an old service's key never opens a new address and a private-network
 * approval never carries over to a different place.
 */
export function planRemoteSave(
  existing: RemoteStored | null,
  wanted: string | undefined,
) {
  if (wanted === undefined)
    return {
      stored: { url: null, sealedSecret: null, allowPrivate: false },
      newSecret: null,
    }

  const same =
    existing?.url != null &&
    existing.sealedSecret != null &&
    new URL(existing.url).origin === new URL(wanted).origin

  if (same)
    return {
      stored: {
        url: wanted,
        sealedSecret: existing.sealedSecret,
        allowPrivate: existing.allowPrivate,
      },
      newSecret: null,
    }

  const secret = generateRemoteSecret()

  return {
    stored: {
      url: wanted,
      sealedSecret: sealRemoteSecret(secret),
      allowPrivate: false,
    },
    newSecret: secret,
  }
}
