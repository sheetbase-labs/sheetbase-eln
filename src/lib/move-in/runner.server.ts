import { z } from 'zod'

import { PooledClient } from '#/db/pool.server'
import { env } from '#/env.server'
import { createBackgroundSweep } from '#/lib/background-sweep.server'
import { getObjectStorage } from '#/lib/file-storage'
import { logger } from '#/lib/logger'
import { mintPostgrestToken } from '#/lib/postgrest-token'

import { importMoveFile, moveFileJob } from './file-items.server'
import type { MoveFileDeps, MoveFileResult } from './file-items.server'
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
    /** Notebooks and data files still waiting: the runner brings these in. */
    files: z.number().catch(0),
  }),
})

type BatchResult = z.infer<typeof batchResult>['r']

type RunningMove = z.infer<typeof runningMove>

/** How the runner brings a move's notebooks and data files in. */
export interface MoveFileRunner {
  /** Who the import acts as, and where files are kept, for this move. */
  depsFor: (move: RunningMove) => Promise<Omit<MoveFileDeps, 'oldIds'>>
  importFile?: typeof importMoveFile
}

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
  files?: MoveFileRunner,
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
            [claimsFor(move)],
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

        // Everything else is saved: bring the files in, one at a time.
        if (result.status === 'running' && result.files === result.remaining) {
          while (
            files &&
            Date.now() - started < budgetMs &&
            (await runNextFile(conn, move, files))
          )
            saved += 1

          break
        }

        // Let saves that waited for this batch go first.
        await new Promise((resolve) => setTimeout(resolve, pauseMs))
      }
    }
  } finally {
    await conn.end()
  }

  return { batches, saved }
}

function claimsFor(move: RunningMove): string {
  return JSON.stringify({
    role: 'authenticated',
    sub: move.created_by_user_id,
    workspace_id: move.workspace_id,
  })
}

/**
 * Bring the move's next notebook or data file in through the same importer
 * people use, as the person who started the move. The item stays locked while
 * it imports, so no other runner takes it. Returns false when none is waiting.
 */
async function runNextFile(
  conn: MoveConnection,
  move: RunningMove,
  files: MoveFileRunner,
): Promise<boolean> {
  try {
    await conn.query('BEGIN')
    await conn.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      claimsFor(move),
    ])

    const next = await conn.query('SELECT api.lab_move_next_file($1) AS j', [
      move.id,
    ])

    const job = moveFileJob
      .nullable()
      .parse(z.object({ j: z.unknown() }).parse(next.rows[0]).j)

    if (!job) {
      await conn.query('COMMIT')

      return false
    }

    const deps = await files.depsFor(move)

    let result: MoveFileResult

    try {
      result = await (files.importFile ?? importMoveFile)(job, {
        ...deps,
        oldIds: async (ids) => {
          const found = await conn.query(
            'SELECT api.lab_move_old_ids($1, $2) AS r',
            [move.id, ids],
          )

          return z
            .object({ r: z.record(z.string(), z.string()) })
            .parse(found.rows[0]).r
        },
      })
    } catch (error) {
      logger.warn('lab move file failed', {
        moveId: move.id,
        itemId: job.id,
        error: error instanceof Error ? error.message : String(error),
      })
      result = { error: 'This file could not be brought in. Try again.' }
    }

    await conn.query('SELECT api.finish_lab_move_file($1, $2::jsonb)', [
      job.id,
      JSON.stringify(result),
    ])
    await conn.query('COMMIT')

    return true
  } catch (error) {
    await conn.query('ROLLBACK').catch(() => {})
    logger.warn('lab move file step failed', {
      moveId: move.id,
      error: error instanceof Error ? error.message : String(error),
    })

    return false
  }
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
    await runLabMoves(defaultConnect, TICK_BUDGET_MS, BATCH_PAUSE_MS, {
      depsFor: async (move) => ({
        context: {
          userId: move.created_by_user_id,
          workspaceId: move.workspace_id,
          sessionId: 'lab-move',
          token: await mintPostgrestToken(env.PGRST_JWT_SECRET, {
            userId: move.created_by_user_id,
            workspaceId: move.workspace_id,
            sessionId: 'lab-move',
            ttlSeconds: 900,
          }),
        },
        request: new Request(env.BETTER_AUTH_URL),
        storage: getObjectStorage(),
      }),
    })
  }, LAB_MOVE_INTERVAL_MS)
}
