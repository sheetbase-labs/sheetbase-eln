import { z } from 'zod'

import { PooledClient } from '#/db/pool.server'
import { env } from '#/env.server'
import { createBackgroundSweep } from '#/lib/background-sweep.server'
import { logger } from '#/lib/logger'

import { MOVE_BATCH_SIZE } from './kinds'

export const LAB_MOVE_INTERVAL_MS = 5_000

/** How long one tick keeps saving before it lets the next tick carry on. */
const TICK_BUDGET_MS = 20_000

// Between batches, so a save that waited for one gets the ID counter before
// the next batch takes it again.
const BATCH_PAUSE_MS = 100

/** A move the runner works on: saving it, or taking it back. */
const ACTIVE: ReadonlySet<string> = new Set(['running', 'undoing'])

export interface MoveConnection {
  query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }>
  end: () => Promise<void>
}

const runningMove = z.object({
  id: z.string(),
  workspace_id: z.string(),
  created_by_user_id: z.string(),
})

const batchResult = z.object({
  r: z.object({
    done: z.number(),
    failed: z.number(),
    remaining: z.number(),
    status: z.string(),
  }),
})

type BatchResult = z.infer<typeof batchResult>['r']

/**
 * Save (or, when undoing, archive) the next items of every running move, one
 * short transaction per batch
 * and as the person who started the move, so their rights apply and other
 * people's saves only ever wait for one batch.
 */
export async function runLabMoves(
  connect: () => Promise<MoveConnection>,
  budgetMs = TICK_BUDGET_MS,
  pauseMs = BATCH_PAUSE_MS,
): Promise<{ batches: number; saved: number }> {
  const conn = await connect()
  const started = Date.now()
  let batches = 0
  let saved = 0

  try {
    const moves = await conn.query(
      `SELECT DISTINCT ON (workspace_id) id, workspace_id, created_by_user_id
         FROM api.lab_moves WHERE status IN ('running', 'undoing')
        ORDER BY workspace_id, started_at`,
    )

    for (const move of z.array(runningMove).parse(moves.rows)) {
      while (Date.now() - started < budgetMs) {
        let result: BatchResult

        try {
          await conn.query('BEGIN')
          await conn.query(
            `SELECT set_config('request.jwt.claims', $1, true)`,
            [
              JSON.stringify({
                role: 'authenticated',
                sub: move.created_by_user_id,
                workspace_id: move.workspace_id,
              }),
            ],
          )

          const batch = await conn.query(
            'SELECT api.run_lab_move_batch($1, $2) AS r',
            [move.id, MOVE_BATCH_SIZE],
          )

          await conn.query('COMMIT')
          result = batchResult.parse(batch.rows[0]).r
        } catch (error) {
          await conn.query('ROLLBACK').catch(() => {})
          logger.warn('lab move batch failed', {
            moveId: move.id,
            error: error instanceof Error ? error.message : String(error),
          })
          break
        }

        batches += 1
        saved += result.done

        if (!ACTIVE.has(result.status) || result.remaining === 0) break

        // Let saves that waited for this batch go first.
        await new Promise((resolve) => setTimeout(resolve, pauseMs))
      }
    }
  } finally {
    await conn.end()
  }

  return { batches, saved }
}

async function defaultConnect(): Promise<MoveConnection> {
  const client = new PooledClient({ connectionString: env.DATABASE_URL })

  await client.connect()

  return client
}

const sweep = createBackgroundSweep('lab-moves')

/** Every few seconds: carry on with any lab move that is running. */
export function startLabMoveRunner(): void {
  sweep.start(async () => {
    await runLabMoves(defaultConnect)
  }, LAB_MOVE_INTERVAL_MS)
}
