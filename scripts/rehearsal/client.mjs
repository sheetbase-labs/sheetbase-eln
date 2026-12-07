// The person's side of the install rehearsal: ask for an emailed sign-in link,
// read it from the mail sink, open it, and keep the session cookie. The
// app's address is https (production insists on it) but nothing listens there,
// so requests go to the app's real port and the Secure cookie is replayed by
// hand.
//
//   node client.mjs signin <email>   sign in with an emailed link
//   node client.mjs check  <email>   the saved session still works
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const [command, email] = process.argv.slice(2)
const dir = process.env.REHEARSAL_DIR
const publicUrl = new URL(process.env.BETTER_AUTH_URL)
const local = `http://127.0.0.1:${process.env.APP_PORT ?? '3000'}`
const cookieFile = join(dir, 'cookies', `${email}.txt`)

function fail(message) {
  process.stderr.write(`FAIL ${message}\n`)
  process.exit(1)
}

function decodeQuotedPrintable(text) {
  return text
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, hex) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
}

function mailFor(address) {
  const folder = join(dir, 'mail')

  for (const file of readdirSync(folder).sort(
    (a, b) => Number.parseInt(b) - Number.parseInt(a),
  )) {
    const raw = readFileSync(join(folder, file), 'utf8')

    if (raw.includes(`To: ${address}`)) return decodeQuotedPrintable(raw)
  }

  return undefined
}

async function waitForMail(address) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const mail = mailFor(address)

    if (mail) return mail
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  return fail(`no sign-in email reached ${address}`)
}

async function signin() {
  const asked = await fetch(`${local}/api/auth/sign-in/magic-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: publicUrl.origin },
    body: JSON.stringify({ email, callbackURL: '/' }),
  })

  if (!asked.ok) fail(`asking for a link for ${email}: ${asked.status}`)

  const mail = await waitForMail(email)

  const link = /https?:\/\/[^\s]+\/api\/auth\/magic-link\/verify\?[^\s]+/.exec(
    mail,
  )?.[0]

  if (!link) fail('the email holds no sign-in link')

  const opened = await fetch(
    `${local}${new URL(link).pathname}${new URL(link).search}`,
    { redirect: 'manual' },
  )

  const cookies = opened.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .filter((cookie) => cookie.includes('session_token'))

  if (opened.status !== 302 || cookies.length === 0) {
    fail(`opening the link: ${opened.status}, no session cookie`)
  }

  mkdirSync(join(dir, 'cookies'), { recursive: true })
  writeFileSync(cookieFile, cookies.join('; '))
  process.stdout.write(`signed in ${email}\n`)
}

async function check() {
  const cookie = readFileSync(cookieFile, 'utf8')
  const headers = { cookie, origin: publicUrl.origin }

  const session = await (
    await fetch(`${local}/api/auth/get-session`, { headers })
  ).json()

  if (session?.user?.email !== email) {
    fail(`${email} is not signed in any more: ${JSON.stringify(session)}`)
  }

  const home = await fetch(`${local}/`, { headers, redirect: 'manual' })

  if (home.status !== 200) {
    fail(`${email} got ${home.status} for the home page`)
  }

  process.stdout.write(`${email} still signed in, home page opens\n`)
}

if (command === 'signin') await signin()
else if (command === 'check') await check()
else fail('usage: client.mjs signin|check <email>')
