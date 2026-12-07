// Asks the assistant on a running Sheetbase one short question and fails when
// no answer comes back. Used by .github/workflows/assistant-check.yml against
// the live demo. Usage: node scripts/check-live-assistant.mjs [baseUrl]
const base = (process.argv[2] ?? process.env.SHEETBASE_URL ?? 'https://sheetbase.dev').replace(/\/$/, '')
const attempts = 2
const timeoutMs = 60_000

async function workspaceId() {
  const response = await fetch(`${base}/api/db/workspaces?select=id&limit=1`, {
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`workspace lookup returned ${response.status}`)
  const rows = await response.json()
  if (!rows[0]?.id) throw new Error('no workspace to ask in')
  return rows[0].id
}

/** Reads the UI message stream and returns the answer text or the stream's error. */
export function readStream(body) {
  let text = ''
  let error = null
  for (const line of body.split('\n')) {
    if (!line.startsWith('data: ')) continue
    let part
    try {
      part = JSON.parse(line.slice(6))
    } catch {
      continue
    }
    if (part.type === 'text-delta') text += part.delta ?? ''
    if (part.type === 'error') error = part.errorText ?? 'unknown error'
  }
  return { text: text.trim(), error }
}

async function ask(id) {
  const response = await fetch(`${base}/api/assistant/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      workspaceId: id,
      messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`chat returned ${response.status}`)
  const { text, error } = readStream(await response.text())
  if (error) throw new Error(error)
  if (!text) throw new Error('the assistant returned an empty answer')
  return text
}

async function main() {
  let last = 'unknown'
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const answer = await ask(await workspaceId())
      console.log(`assistant answered on ${base}: ${answer.slice(0, 80)}`)
      return
    } catch (cause) {
      last = cause instanceof Error ? cause.message : String(cause)
      console.error(`attempt ${attempt} failed: ${last}`)
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 20_000))
    }
  }
  console.error(`::error::The assistant on ${base} is not answering: ${last}`)
  process.exit(1)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
