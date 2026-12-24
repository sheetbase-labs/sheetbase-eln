import { PooledClient } from '#/db/pool.server'
import { env } from '#/env.server'
import { getAppSession } from '#/lib/auth'
import { logger } from './logger'
import {
  evaluateRecordFormulas,
  recordFormulaSnapshotSchema,
} from './record-formula'
import { z } from 'zod'

const requestInput = z.strictObject({ recordId: z.string().uuid() })

const appliedSchema = z.object({
  status: z.enum(['applied', 'kept', 'stale']),
  reason: z.string().optional(),
})

export type RecordFormulaRefresh =
  | { status: 'applied' | 'unchanged' | 'stale' }
  | { status: 'kept'; reason: string }

async function withFormulaRole<Result>(
  work: (query: PooledClient['query']) => Promise<Result>,
): Promise<Result> {
  const client = new PooledClient({
    connectionString: env.FORMULA_DATABASE_URL,
  })

  await client.connect()

  try {
    await client.query('BEGIN')
    await client.query('SET LOCAL ROLE formula_writer')

    const result = await work(client.query.bind(client))

    await client.query('COMMIT')

    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    await client.end()
  }
}

async function snapshot(actor: string, recordId: string) {
  const rows = await withFormulaRole((query) =>
    query<{ snapshot: unknown }>(
      'SELECT internal.record_formula_snapshot($1,$2) AS snapshot',
      [actor, recordId],
    ),
  )

  return recordFormulaSnapshotSchema.parse(rows.rows[0]?.snapshot)
}

/**
 * Works a record's calculated fields out from its other fields and stores them.
 * A signed record and a record waiting for review keep what they had.
 */
export async function refreshRecordFormulas(
  actor: string,
  recordId: string,
): Promise<RecordFormulaRefresh> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await snapshot(actor, recordId)

    if (current.locked) return { status: 'kept', reason: 'locked' }

    if (current.held) return { status: 'kept', reason: 'in_review' }

    if (!current.fields.some((field) => 'formula' in field.validation))
      return { status: 'unchanged' }

    const computed = evaluateRecordFormulas(current)

    const outcome = await withFormulaRole((query) =>
      query<{ result: unknown }>(
        'SELECT internal.apply_trusted_record_formulas($1,$2,$3,$4::jsonb,$5::jsonb) AS result',
        [
          actor,
          recordId,
          current.inputsHash,
          JSON.stringify(computed.values),
          JSON.stringify(computed.results),
        ],
      ),
    )

    const applied = appliedSchema.parse(outcome.rows[0]?.result)

    if (applied.status === 'applied') return { status: 'applied' }

    if (applied.status === 'kept')
      return { status: 'kept', reason: applied.reason ?? 'locked' }
  }

  return { status: 'stale' }
}

/** Records whose calculated values are behind their fields, worked out again. */
export async function sweepRecordFormulas(limit = 200): Promise<number> {
  const due = await withFormulaRole((query) =>
    query<{ record_id: string; actor_user_id: string | null }>(
      'SELECT record_id, actor_user_id FROM internal.records_needing_formulas($1)',
      [limit],
    ),
  )

  let applied = 0

  for (const row of due.rows) {
    if (!row.actor_user_id) continue

    try {
      const outcome = await refreshRecordFormulas(
        row.actor_user_id,
        row.record_id,
      )

      if (outcome.status === 'applied') applied += 1
    } catch (error) {
      logger.warn('record formulas could not be refreshed', {
        record_id: row.record_id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return applied
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status })
}

export async function handleRecordFormulas(request: Request) {
  const session = await getAppSession(request.headers)

  if (!session)
    return errorResponse(401, 'unauthenticated', 'Authentication is required.')

  const parsed = requestInput.safeParse(await request.json().catch(() => null))

  if (!parsed.success)
    return errorResponse(400, 'invalid_request', 'A record id is required.')

  try {
    return Response.json(
      await refreshRecordFormulas(session.user.id, parsed.data.recordId),
    )
  } catch (error) {
    const code = z.object({ code: z.string() }).safeParse(error)

    if (code.success && code.data.code === '42501')
      return errorResponse(403, 'forbidden', 'That record is unavailable.')

    logger.error('record formulas failed', {
      record_id: parsed.data.recordId,
      error: error instanceof Error ? error.message : String(error),
    })

    return errorResponse(
      500,
      'formulas_failed',
      'The calculated fields could not be worked out.',
    )
  }
}
