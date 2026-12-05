import { logger } from '#/lib/logger'
import type { z } from 'zod'

export interface ChangeEventWire {
  id: string
  workspaceId: string
  sequence: number
  entityType: string
  entityUuid: string
  operation: string
  recordId: string | null
  projectId: string | null
  actorUserId: string | null
  actorCredentialId: string | null
  clientId: string | null

  payload: Record<string, z.core.util.JSONType>
  createdAt: string
}

export interface Unsubscribe {
  (): void
}

export interface ReplayResult {
  events: ChangeEventWire[]

  hasMore: boolean

  earliestAvailableSeq: number
}

export interface SseDeps {
  getSession: (headers: Headers) => Promise<{
    user: { id: string }
    session: { id: string }
  } | null>
  getWorkspaceForUser: (userId: string) => Promise<{ id: string } | null>

  readEvents: (
    workspaceId: string,
    afterSeq: number,
    limit: number,
    userId: string,
  ) => Promise<ReplayResult>

  latestSequence?: (workspaceId: string, userId: string) => Promise<number>

  subscribe: (
    workspaceId: string,
    onEvent: (event: ChangeEventWire) => void,
    userId: string,
  ) => Promise<Unsubscribe>

  isSessionValid: (headers: Headers, workspaceId: string) => Promise<boolean>

  now: () => number
}

export const REPLAY_BOUND = 500

export const HEARTBEAT_INTERVAL_MS = 15_000

export const SESSION_CHECK_INTERVAL_MS = 30_000

export function parseLastEventId(headers: Headers): number {
  const raw = headers.get('last-event-id')

  if (raw === null) return 0
  const n = Number.parseInt(raw, 10)

  if (!Number.isFinite(n) || n < 0) return 0

  return n
}

export function formatSseEvent(event: ChangeEventWire): string {
  const data = JSON.stringify(event)

  return `id: ${event.sequence}\nevent: change\ndata: ${data}\n\n`
}

export function formatControlEvent(
  type: 'reset' | 'hello' | 'bye',

  data: Record<string, z.core.util.JSONType>,
): string {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
}

export function formatHeartbeat(): string {
  return `:heartbeat\n\n`
}

export interface ReplayReset {
  reason: 'history_unavailable' | 'replay_bound'
  resumeFrom: number
}

export interface ReplayDecision {
  events: ChangeEventWire[]
  reset: ReplayReset | null
}

export function decideReplay(
  afterSeq: number,
  replay: ReplayResult,
): ReplayDecision {
  if (afterSeq > 0 && afterSeq < replay.earliestAvailableSeq) {
    return {
      events: [],
      reset: {
        reason: 'history_unavailable',
        resumeFrom: replay.earliestAvailableSeq,
      },
    }
  }

  if (replay.hasMore && replay.events.length > 0) {
    const lastSeq = replay.events[replay.events.length - 1].sequence

    return {
      events: replay.events,
      reset: { reason: 'replay_bound', resumeFrom: lastSeq },
    }
  }

  return { events: replay.events, reset: null }
}

export interface SseHandlerOptions {
  replayBound?: number
  heartbeatIntervalMs?: number
  sessionCheckIntervalMs?: number
}

export async function handleSseRequest(
  request: Request,
  deps: SseDeps,
  options: SseHandlerOptions = {},
): Promise<Response> {
  const replayBound = options.replayBound ?? REPLAY_BOUND

  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS

  const sessionCheckIntervalMs =
    options.sessionCheckIntervalMs ?? SESSION_CHECK_INTERVAL_MS

  const session = await deps.getSession(request.headers)

  if (!session) {
    return Response.json(
      { error: { category: 'unauthenticated', message: 'Sign in required.' } },
      { status: 401 },
    )
  }

  const workspace = await deps.getWorkspaceForUser(session.user.id)

  if (!workspace) {
    return Response.json(
      { error: { category: 'no_workspace', message: 'No active workspace.' } },
      { status: 403 },
    )
  }

  const lastSeen = parseLastEventId(request.headers)

  const url = new URL(request.url)
  const afterParam = url.searchParams.get('after')

  const hasCursor =
    request.headers.get('last-event-id') !== null ||
    (afterParam !== null && /^\d+$/.test(afterParam))

  let afterSeq =
    afterParam !== null && /^\d+$/.test(afterParam)
      ? Number.parseInt(afterParam, 10)
      : lastSeen

  if (!hasCursor && deps.latestSequence) {
    try {
      afterSeq = await deps.latestSequence(workspace.id, session.user.id)
    } catch {
      // Fall back to replaying from the start; the client reconciles.
    }
  }

  const encoder = new TextEncoder()
  const controller = new ReadableStreamDefaultControllerHolder()

  let unsub: Unsubscribe | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let sessionTimer: ReturnType<typeof setInterval> | null = null
  let closed = false
  const isClosed = () => closed

  function send(chunk: string): void {
    if (closed) return

    try {
      controller.enqueue(encoder.encode(chunk))
    } catch {
      close(new Error('stream gone'))
    }
  }

  const onRequestAbort = () => close(new Error('client_aborted'))

  function close(reason?: Error): void {
    if (closed) return
    closed = true

    request.signal.removeEventListener('abort', onRequestAbort)

    if (heartbeatTimer) clearInterval(heartbeatTimer)
    heartbeatTimer = null

    if (sessionTimer) clearInterval(sessionTimer)
    sessionTimer = null

    if (unsub) {
      try {
        unsub()
      } catch {
        /* best effort */
      }

      unsub = null
    }

    try {
      controller.close()
    } catch {
      /* already closed */
    }

    if (reason) {
      logger.info('sse connection closed', {
        workspace_id: workspace?.id,
        reason: reason.message,
      })
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controllerInner) {
      controller.attach(controllerInner)

      if (request.signal.aborted) {
        close(new Error('client_aborted'))
      } else {
        request.signal.addEventListener('abort', onRequestAbort, {
          once: true,
        })
      }

      if (isClosed()) return

      send(
        formatControlEvent('hello', {
          workspaceId: workspace.id,
          resumeFrom: afterSeq,
        }),
      )

      const liveBuffer: ChangeEventWire[] = []
      let replayDone = false

      let lastDeliveredSeq = afterSeq

      try {
        const subscription = await deps.subscribe(
          workspace.id,
          (event) => {
            if (!replayDone) {
              liveBuffer.push(event)
            } else if (event.sequence > lastDeliveredSeq) {
              lastDeliveredSeq = event.sequence
              send(formatSseEvent(event))
            }
          },
          session.user.id,
        )

        if (isClosed()) {
          try {
            subscription()
          } catch {
            /* best effort */
          }

          return
        }

        unsub = subscription
      } catch {
        send(formatControlEvent('bye', { reason: 'subscribe_failed' }))
        close(new Error('subscribe_failed'))

        return
      }

      let replay: ReplayResult

      try {
        replay = await deps.readEvents(
          workspace.id,
          afterSeq,
          replayBound,
          session.user.id,
        )
      } catch (err) {
        send(
          formatControlEvent('bye', {
            reason: 'replay_failed',
            message: err instanceof Error ? err.message : 'replay_failed',
          }),
        )
        close(new Error('replay_failed'))

        return
      }

      if (isClosed()) return

      const decision = decideReplay(afterSeq, replay)

      for (const event of decision.events) {
        send(formatSseEvent(event))
      }

      if (decision.reset) {
        send(
          formatControlEvent('reset', {
            reason: decision.reset.reason,
            resumeFrom: decision.reset.resumeFrom,
          }),
        )

        close(new Error(decision.reset.reason))

        return
      }

      lastDeliveredSeq =
        decision.events.length > 0
          ? decision.events[decision.events.length - 1].sequence
          : afterSeq

      for (const buffered of liveBuffer) {
        if (buffered.sequence > lastDeliveredSeq) {
          lastDeliveredSeq = buffered.sequence
          send(formatSseEvent(buffered))
        }
      }

      replayDone = true

      if (isClosed()) return

      heartbeatTimer = setInterval(() => {
        send(formatHeartbeat())
      }, heartbeatIntervalMs)

      sessionTimer = setInterval(async () => {
        try {
          if (isClosed()) return
          const valid = await deps.isSessionValid(request.headers, workspace.id)

          if (isClosed()) return

          if (!valid) {
            send(formatControlEvent('bye', { reason: 'session_expired' }))
            close(new Error('session_expired'))
          }
        } catch {
          close(new Error('session_check_failed'))
        }
      }, sessionCheckIntervalMs)
    },
    cancel() {
      close(new Error('client_cancelled'))
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',

      'x-accel-buffering': 'no',
      connection: 'keep-alive',
    },
  })
}

class ReadableStreamDefaultControllerHolder {
  private ctl: ReadableStreamDefaultController<Uint8Array> | null = null
  attach(ctl: ReadableStreamDefaultController<Uint8Array>): void {
    this.ctl = ctl
  }
  enqueue(chunk: Uint8Array): void {
    this.ctl?.enqueue(chunk)
  }
  close(): void {
    try {
      this.ctl?.close()
    } catch {
      /* already closed */
    }
  }
}
