import {
  isWorkspaceStaffRole,
  isWorkspaceWriterRole,
} from '#/lib/workspace-roles'
import { z } from 'zod'

import { PooledClient } from '#/db/pool.server'
import { annotateRequest } from '#/lib/request-log'
import type { QueryResultRow } from 'pg'

import { db } from '#/db/client.server'
import { env } from '#/env.server'
import {
  hasScope,
  readBearerToken,
  verifyExternalCredential,
} from '#/lib/external-token'
import { getAppSession } from '#/lib/auth'
import { createRateLimiter } from '#/lib/rate-limit'
import {
  reproducePipelineRun,
  tryPipelineDraft,
  validatePipelineResume,
} from './pipeline-execute.server'
import type {
  ExecConnection,
  PipelineExecuteDeps,
  PipelineTrialReport,
} from './pipeline-execute.server'
import {
  enqueuePipelineResume,
  enqueuePipelineRun,
  getPipelineJobState,
  wakePipelineWorker,
} from './pipeline-queue.server'
import type { PipelineJobState } from './pipeline-queue.server'
import { loadSigningKey, verifyRunManifest } from './pipeline-manifest.server'
import type {
  ManifestVerification,
  RunManifest,
} from './pipeline-manifest.server'
import type { PipelineRunWire } from './pipelines/types'
import { pipelineJsonObjectSchema } from './pipelines/types'

export interface PipelineRunRequestDeps {
  getSession: (headers: Headers) => Promise<{ user: { id: string } } | null>

  getTokenUser?: (headers: Headers) => Promise<{ user: { id: string } } | null>
  connect: () => Promise<ExecConnection>

  wake?: () => void

  tryDraft?: typeof tryPipelineDraft
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const anyObject = z.looseObject({})

const jsonObjectOrEmpty = z
  .unknown()
  .transform((value) => (anyObject.safeParse(value).success ? value : {}))
  .pipe(pipelineJsonObjectSchema)

const inputVersionsOrEmpty = z
  .unknown()
  .transform((value) => (anyObject.safeParse(value).success ? value : {}))
  .pipe(z.record(z.string(), z.string()))

const executeBodySchema = z.object({
  runId: z.string().regex(UUID),
  answer: z.unknown().optional(),
})

const trialBodySchema = z.object({
  workspaceId: z.string().regex(UUID),
  configuration: anyObject,
  inputVersions: inputVersionsOrEmpty.optional(),
  parameters: jsonObjectOrEmpty.optional(),
})

const reproduceBodySchema = z.object({
  runId: z.string().regex(UUID),
  tolerance: z.number().finite().min(0).max(1).optional().catch(undefined),
})

function responseError(
  status: number,
  code: string,
  message: string,
): Response {
  if (status >= 500) annotateRequest({ error: { code, message } })

  return Response.json({ error: { code, message } }, { status })
}

interface RunAccess {
  workspace_id: string
  status: string
  role: string | null
}

async function loadAccess(
  conn: ExecConnection,
  runId: string,
  userId: string,
): Promise<RunAccess | null> {
  const { rows } = await conn.query<RunAccess & QueryResultRow>(
    `SELECT r.workspace_id, r.status,
            (SELECT m.role FROM api.workspace_memberships m
              WHERE m.workspace_id = r.workspace_id AND m.user_id = $2
                AND m.suspended_at IS NULL) AS role
       FROM api.pipeline_runs r WHERE r.id = $1`,
    [runId, userId],
  )

  return rows.at(0) ?? null
}

async function loadRunWire(
  conn: ExecConnection,
  runId: string,
): Promise<PipelineRunWire | null> {
  const { rows } = await conn.query<PipelineRunWire & QueryResultRow>(
    'SELECT * FROM api.pipeline_runs WHERE id = $1',
    [runId],
  )

  return rows.at(0) ?? null
}

function answerStatus(code: string | undefined): number {
  if (code === 'run_not_found') return 404

  if (code === 'invalid_answer') return 400

  return 409
}

export async function handlePipelineExecute(
  request: Request,
  deps: PipelineRunRequestDeps = defaultDeps,
): Promise<Response> {
  const session = await deps.getSession(request.headers)

  if (!session) {
    return responseError(401, 'unauthenticated', 'Authentication is required.')
  }

  let raw: unknown

  try {
    raw = await request.json()
  } catch {
    return responseError(
      400,
      'invalid_request',
      'A JSON request body is required.',
    )
  }

  const parsed = executeBodySchema.safeParse(raw)

  if (!parsed.success) {
    return responseError(400, 'invalid_request', 'A valid runId is required.')
  }

  const { runId, answer } = parsed.data

  const hasAnswer = answer !== undefined
  const userId = session.user.id

  const conn = await deps.connect()

  try {
    const access = await loadAccess(conn, runId, userId)

    if (access)
      annotateRequest({
        workspace: { id: access.workspace_id },
        pipeline_run: { id: runId },
      })

    if (!access)
      return responseError(404, 'run_not_found', 'Pipeline run not found.')

    if (!isWorkspaceWriterRole(access.role)) {
      return responseError(
        hasAnswer ? 409 : 422,
        'workspace_membership_required',
        'You are not a workspace writer for the workspace that owns this run.',
      )
    }

    if (hasAnswer) {
      const checked = await validatePipelineResume(
        userId,
        runId,
        answer,
        pipelineExecuteDeps(deps),
      )

      if (!checked.ok) {
        return responseError(
          answerStatus(checked.report.errorCode),
          checked.report.errorCode ?? 'execution_failed',
          checked.report.errorMessage ?? 'The decision was rejected.',
        )
      }

      const queued = await enqueuePipelineResume(conn, {
        runId,
        workspaceId: access.workspace_id,
        actorUserId: userId,
        answer,
      })

      if (!queued) {
        return responseError(
          409,
          'run_not_waiting',
          'This run is already being resumed.',
        )
      }

      ;(deps.wake ?? wakePipelineWorker)()

      return Response.json(await loadRunWire(conn, runId), { status: 202 })
    }

    if (access.status === 'running') {
      await enqueuePipelineRun(conn, runId)
      ;(deps.wake ?? wakePipelineWorker)()

      return Response.json(await loadRunWire(conn, runId), { status: 202 })
    }

    return Response.json(await loadRunWire(conn, runId))
  } finally {
    await conn.end().catch(() => {})
  }
}

const trialLimiter = createRateLimiter({ maxRequests: 30, windowSeconds: 60 })
const TRIAL_BODY_BYTES = 512 * 1024

export async function handlePipelineTryDraft(
  request: Request,
  deps: PipelineRunRequestDeps = defaultDeps,
): Promise<Response> {
  const session = await deps.getSession(request.headers)

  if (!session) {
    return responseError(401, 'unauthenticated', 'Authentication is required.')
  }

  const decision = trialLimiter.hit(`try-draft:${session.user.id}`)

  if (!decision.allowed) {
    return responseError(
      429,
      'rate_limited',
      `Too many trial runs. Try again in ${decision.retryAfterSeconds ?? 60} seconds.`,
    )
  }

  let raw: unknown

  try {
    const text = await request.text()

    if (text.length > TRIAL_BODY_BYTES) {
      return responseError(413, 'body_too_large', 'The draft is too large.')
    }

    raw = JSON.parse(text)
  } catch {
    return responseError(
      400,
      'invalid_request',
      'A JSON request body is required.',
    )
  }

  const draft = trialBodySchema.safeParse(raw)

  if (!draft.success) {
    const field = draft.error.issues[0]?.path[0]

    if (field === 'parameters') {
      return responseError(
        400,
        'invalid_request',
        'parameters must contain finite JSON values.',
      )
    }

    if (field === 'inputVersions') {
      return responseError(
        400,
        'invalid_request',
        'inputVersions must map each input to a Dataset Version id.',
      )
    }

    return responseError(
      400,
      'invalid_request',
      'workspaceId and configuration are required.',
    )
  }

  const body = draft.data

  annotateRequest({ workspace: { id: body.workspaceId } })

  const report: PipelineTrialReport = await (deps.tryDraft ?? tryPipelineDraft)(
    session.user.id,
    {
      workspaceId: body.workspaceId,
      configuration: body.configuration,
      inputVersions: body.inputVersions ?? {},
      parameters: body.parameters ?? {},
    },
    pipelineExecuteDeps(deps),
  )

  if (!report.ok && report.errorCode === 'workspace_membership_required') {
    return responseError(403, report.errorCode, report.errorMessage)
  }

  return Response.json(report, { headers: { 'Cache-Control': 'no-store' } })
}

const reproduceLimiter = createRateLimiter({
  maxRequests: 20,
  windowSeconds: 60,
})

export async function handlePipelineReproduce(
  request: Request,
  deps: PipelineRunRequestDeps = defaultDeps,
): Promise<Response> {
  const caller =
    (await deps.getSession(request.headers)) ??
    (deps.getTokenUser ? await deps.getTokenUser(request.headers) : null)

  if (!caller) {
    return responseError(401, 'unauthenticated', 'Authentication is required.')
  }

  const decision = reproduceLimiter.hit(`reproduce:${caller.user.id}`)

  if (!decision.allowed) {
    return responseError(
      429,
      'rate_limited',
      `Too many reproductions. Try again in ${decision.retryAfterSeconds ?? 60} seconds.`,
    )
  }

  let raw: unknown

  try {
    raw = await request.json()
  } catch {
    return responseError(
      400,
      'invalid_request',
      'A JSON request body is required.',
    )
  }

  const parsed = reproduceBodySchema.safeParse(raw)

  if (!parsed.success) {
    return responseError(400, 'invalid_request', 'A valid runId is required.')
  }

  const report = await reproducePipelineRun(
    caller.user.id,
    { runId: parsed.data.runId, tolerance: parsed.data.tolerance },
    pipelineExecuteDeps(deps),
  )

  if (!report.ok) {
    const status =
      report.errorCode === 'run_not_found'
        ? 404
        : report.errorCode === 'workspace_membership_required'
          ? 403
          : report.errorCode === 'run_not_finished'
            ? 409
            : 500

    return responseError(
      status,
      report.errorCode ?? 'pipeline_internal',
      report.errorMessage ?? 'The run could not be reproduced.',
    )
  }

  return Response.json(report.reproduction, {
    headers: { 'Cache-Control': 'no-store' },
  })
}

export interface PipelineRunStateBody {
  run: PipelineRunWire
  job: PipelineJobState | null
}

export async function handlePipelineRunState(
  request: Request,
  deps: PipelineRunRequestDeps = defaultDeps,
): Promise<Response> {
  const session = await deps.getSession(request.headers)

  if (!session) {
    return responseError(401, 'unauthenticated', 'Authentication is required.')
  }

  const runId = new URL(request.url).searchParams.get('runId')

  if (!runId || !UUID.test(runId)) {
    return responseError(400, 'invalid_request', 'A valid runId is required.')
  }

  const conn = await deps.connect()

  try {
    const access = await loadAccess(conn, runId, session.user.id)

    if (access)
      annotateRequest({
        workspace: { id: access.workspace_id },
        pipeline_run: { id: runId },
      })

    if (!access || !isWorkspaceStaffRole(access.role))
      return responseError(404, 'run_not_found', 'Pipeline run not found.')
    const run = await loadRunWire(conn, runId)

    if (!run)
      return responseError(404, 'run_not_found', 'Pipeline run not found.')

    const body: PipelineRunStateBody = {
      run,
      job: await getPipelineJobState(conn, runId),
    }

    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } })
  } finally {
    await conn.end().catch(() => {})
  }
}

export interface PipelineManifestBody {
  runId: string
  sequence: number
  manifest: RunManifest
  manifestDigest: string
  previousDigest: string | null
  signature: string | null
  signatureAlgorithm: string | null
  keyId: string | null
  signedAt: string

  publicKey: string | null

  verification: ManifestVerification
}

export async function handlePipelineManifest(
  request: Request,
  deps: PipelineRunRequestDeps = defaultDeps,
): Promise<Response> {
  const session = await deps.getSession(request.headers)

  if (!session) {
    return responseError(401, 'unauthenticated', 'Authentication is required.')
  }

  const runId = new URL(request.url).searchParams.get('runId')

  if (!runId || !UUID.test(runId)) {
    return responseError(400, 'invalid_request', 'A valid runId is required.')
  }

  const conn = await deps.connect()

  try {
    const access = await loadAccess(conn, runId, session.user.id)

    if (!access || !isWorkspaceStaffRole(access.role))
      return responseError(404, 'run_not_found', 'Pipeline run not found.')

    const { rows } = await conn.query<{
      sequence: string
      manifest: RunManifest
      manifest_digest: string
      previous_digest: string | null
      signature: string | null
      signature_algorithm: string | null
      key_id: string | null
      signed_at: Date
    }>(
      `SELECT sequence::text, manifest, manifest_digest, previous_digest,
              signature, signature_algorithm, key_id, signed_at
         FROM api.pipeline_run_manifests WHERE run_id = $1`,
      [runId],
    )

    const row = rows.at(0)

    if (!row)
      return responseError(
        404,
        'manifest_not_found',
        'This run has no manifest: only succeeded runs are recorded.',
      )

    const previous = await conn.query<{ manifest_digest: string }>(
      `SELECT manifest_digest FROM api.pipeline_run_manifests
        WHERE workspace_id = $1 AND sequence = $2::bigint - 1`,
      [access.workspace_id, row.sequence],
    )

    const key = loadSigningKey()

    const publicKey =
      key && key.keyId === row.key_id
        ? key.publicKey.export({ type: 'spki', format: 'pem' }).toString()
        : null

    const stored = {
      manifest: row.manifest,
      manifestDigest: row.manifest_digest,
      previousDigest: row.previous_digest,
      signature: row.signature,
    }

    const body: PipelineManifestBody = {
      runId,
      sequence: Number(row.sequence),
      manifest: row.manifest,
      manifestDigest: row.manifest_digest,
      previousDigest: row.previous_digest,
      signature: row.signature,
      signatureAlgorithm: row.signature_algorithm,
      keyId: row.key_id,
      signedAt: row.signed_at.toISOString(),
      publicKey,
      verification: verifyRunManifest(
        stored,
        publicKey,
        previous.rows.at(0)?.manifest_digest ?? null,
      ),
    }

    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } })
  } finally {
    await conn.end().catch(() => {})
  }
}

function pipelineExecuteDeps(
  deps: PipelineRunRequestDeps,
): PipelineExecuteDeps {
  return { getSession: deps.getSession, connect: deps.connect }
}

const defaultDeps: PipelineRunRequestDeps = {
  getSession: getAppSession,
  async getTokenUser(headers) {
    const token = readBearerToken(headers)

    if (!token) return null

    try {
      const claims = await verifyExternalCredential(
        db,
        token,
        env.PGRST_JWT_SECRET,
      )

      if (!('sub' in claims) || !hasScope(claims.scopes, 'pipelines:write')) {
        return null
      }

      return { user: { id: claims.sub } }
    } catch {
      return null
    }
  },
  async connect() {
    const client = new PooledClient({
      connectionString: env.DATABASE_URL,
      query_timeout: 30_000,
    })

    await client.connect()

    return {
      query: async (text, values = []) => client.query(text, values),
      begin: () => client.query('BEGIN').then(() => undefined),
      commit: () => client.query('COMMIT').then(() => undefined),
      rollback: () => client.query('ROLLBACK').then(() => undefined),
      end: () => client.end(),
    }
  },
}
