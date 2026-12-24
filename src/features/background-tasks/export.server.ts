import { z } from 'zod'

import { env } from '#/env.server'
import { buildProjectArchive, realElnRoutesIo } from '#/lib/eln/routes'
import { safeName } from '#/lib/eln/eln-archive'
import {
  generateStorageKey,
  getObjectStorage,
  newFileObjectId,
} from '#/lib/file-storage'
import type { JobContext } from '#/lib/jobs/define'
import { mintPostgrestToken } from '#/lib/postgrest-token'

/** A finished archive is held in memory once, so it can't be bigger than this. */
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024

const taskParams = z.object({
  state: z.string(),
  done: z.number(),
  params: z.object({ project_id: z.string().uuid() }),
})

const HEARTBEAT_MS = 10_000

const reportReply = z.object({ state: z.string() })

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
}

/**
 * Builds a project's .eln archive for a background export task as the person
 * who asked: every read goes through the data API with a short token for
 * them, so only what they can see is in the file. Progress is reported
 * after each experiment, which is also where a stop is noticed.
 */
export async function runProjectExport(
  taskId: string,
  context: JobContext,
): Promise<void> {
  const actor = context.actor

  if (!actor) throw new Error('an export needs a person to act for')

  const call = async <T>(
    text: string,
    values: unknown[],
    schema: z.ZodType<T>,
  ): Promise<T> =>
    context.asActor(async (client) => {
      const { rows } = await client.query(text, values)

      return z.object({ r: schema }).parse(rows[0]).r
    })

  const sessionId = `background-export-${taskId}`

  const token = () =>
    mintPostgrestToken(env.PGRST_JWT_SECRET, {
      userId: actor.userId,
      workspaceId: actor.workspaceId,
      sessionId,
      ttlSeconds: 300,
    })

  const finish = (
    key: string | null,
    name: string | null,
    bytes: number | null,
    error: string | null,
  ) =>
    call(
      'SELECT api.finish_background_export($1, $2, $3, $4, $5) AS r',
      [taskId, key, name, bytes, error],
      reportReply,
    )

  let beat: ReturnType<typeof setInterval> | undefined

  try {
    const { params, state, done } = await call(
      'SELECT api.get_background_task($1) AS r',
      [taskId],
      taskParams,
    )

    // A second job for a task that is going on or has ended has nothing to do.
    if (state !== 'queued' && state !== 'running') return

    // The archive is built and kept after the last experiment is read; this
    // keeps the dispatcher from taking a slow build for a lost task.
    let progress = done

    beat = setInterval(() => {
      void call(
        'SELECT api.report_background_export($1, $2) AS r',
        [taskId, progress],
        reportReply,
      ).catch(() => undefined)
    }, HEARTBEAT_MS)

    const built = await buildProjectArchive({
      projectId: params.project_id,
      context: {
        userId: actor.userId,
        workspaceId: actor.workspaceId,
        sessionId,
        token: await token(),
      },
      storage: getObjectStorage(),
      io: realElnRoutesIo,
      token,
      onProgress: async (count) => {
        progress = count

        const reply = await call(
          'SELECT api.report_background_export($1, $2) AS r',
          [taskId, count],
          reportReply,
        )

        return reply.state === 'running' && !context.signal.aborted
      },
    })

    if (context.signal.aborted) return

    if (built === 'stopped') {
      await finish(null, null, null, null)

      return
    }

    if (built === 'not_found') {
      await finish(
        null,
        null,
        null,
        'The project is not there, or you can’t see it.',
      )

      return
    }

    if (built === 'too_many') return

    if (built.bytes.length > MAX_ARCHIVE_BYTES) {
      await finish(null, null, null, 'The archive is too big to keep.')

      return
    }

    const key = generateStorageKey(actor.workspaceId, newFileObjectId())

    await getObjectStorage().putStream(
      key,
      streamOf(built.bytes),
      MAX_ARCHIVE_BYTES,
    )
    await finish(key, safeName(built.name, 'export'), built.bytes.length, null)
  } catch (error) {
    if (context.signal.aborted) throw error

    await finish(
      null,
      null,
      null,
      error instanceof Error ? error.message : 'The export failed.',
    )
  } finally {
    clearInterval(beat)
  }
}
