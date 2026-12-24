import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

for (const envFile of ['.env.local', '.env']) {
  try {
    const content = readFileSync(resolve(__dirname, '..', envFile), 'utf8')

    for (const line of content.split('\n')) {
      const match = line.match(/^([A-Z_]+)=(.*)$/)

      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '')
      }
    }
  } catch {
    // file doesn't exist — skip
  }
}

// CI sets this so a failed journey can be read against everything the app said,
// not only the part of it the job log keeps. The same lines still go to the console.
const appLog = process.env.E2E_APP_LOG

if (appLog) {
  mkdirSync(dirname(appLog), { recursive: true })

  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream)

    stream.write = (chunk, ...rest) => {
      try {
        appendFileSync(appLog, chunk)
      } catch {
        // the log is a convenience; never fail the server over it
      }

      return write(chunk, ...rest)
    }
  }
}

await import('./serve-production.mjs')
