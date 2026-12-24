// The background worker: sweeps, schedulers and the job queue, with no web
// server. scripts/serve-production.mjs starts it as a child process by
// default; an install can also run it as its own container
// (`node scripts/start-worker.mjs` with SHEETBASE_WORKER=external on the app).
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { gateIntervals } from './lib/idle-gate.mjs'

// `jobs`: started by a server whose worker only runs when needed
// (SHEETBASE_WORKER=on-demand); it runs queued jobs and exits when done.
// Otherwise this is the full worker: sweeps, schedulers and the job queue.
process.env.SHEETBASE_PROCESS_ROLE =
  process.env.SHEETBASE_PROCESS_ROLE === 'jobs' ? 'jobs' : 'worker'

function writeLog(level, message, fields = {}) {
  const stream =
    level === 'error' || level === 'warn' ? process.stderr : process.stdout

  stream.write(
    `${JSON.stringify({ level, message, timestamp: new Date().toISOString(), process: 'worker', ...fields })}\n`,
  )
}

// CI keeps everything the app said in one file; the worker writes there too.
const appLog = process.env.E2E_APP_LOG

if (appLog) {
  mkdirSync(dirname(appLog), { recursive: true })

  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream)

    stream.write = (chunk, ...rest) => {
      try {
        appendFileSync(appLog, chunk)
      } catch {
        // the log is a convenience; never fail the worker over it
      }

      return write(chunk, ...rest)
    }
  }
}

// The web server sees the requests, so it tells a child worker when the
// install goes idle (to let a sleeping host sleep) and when it is busy again.
let idle = false

if (process.send) {
  gateIntervals({ isIdle: () => idle }, globalThis)

  process.on('message', (message) => {
    if (message?.type !== 'idle' || message.idle === idle) return
    idle = Boolean(message.idle)
    writeLog(
      'info',
      idle ? 'idle: background work paused' : 'active: background work resumed',
    )

    for (const listener of globalThis.__sheetbaseIdleListeners ?? []) {
      listener(idle)
    }
  })

  // The worker ends with the server that started it.
  process.on('disconnect', () => void shutdown('parent gone'))
}

const { default: application } = await import('../.output/server/index.mjs')

let stopping = false

async function shutdown(reason) {
  if (stopping) return
  stopping = true
  writeLog('info', 'background worker stopping', { reason })

  try {
    await globalThis.__sheetbaseStopBackground?.()
  } finally {
    process.exit(0)
  }
}

globalThis.__sheetbaseWorkerQuiet = () => void shutdown('no work left')

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => void shutdown(signal))
}

process.on('unhandledRejection', (reason) => {
  writeLog('error', 'unhandled rejection', {
    errorType: reason instanceof Error ? reason.name : 'NonErrorRejection',
    message: reason instanceof Error ? reason.message : String(reason),
  })
})

// The first request through the app starts background work in this process
// (and only there: the web server's own process leaves it to the worker).
// Keep asking until the database and API answer, as the server does.
const deadline = Date.now() + 90_000

for (;;) {
  try {
    const response = await application.fetch(
      new Request('http://worker.internal/api/health/ready'),
    )

    if (response.ok) break
  } catch {
    // not ready yet
  }

  if (Date.now() >= deadline) {
    writeLog('error', 'background worker could not reach the database and API')
    process.exit(1)
  }

  await new Promise((done) => setTimeout(done, 2_000))
}

writeLog('info', 'background worker ready')

// Nothing listens on a port, so keep the process alive for its timers.
setInterval(() => {}, 1 << 30)
