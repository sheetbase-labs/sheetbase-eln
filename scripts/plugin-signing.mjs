// Make a signing key, or sign a plugin.
//   node scripts/plugin-signing.mjs keygen <name>
//     prints the public entry for plugins/trusted-keys.json and writes the
//     private key to <name>.private.pem. Keep that file outside the repository.
//   node scripts/plugin-signing.mjs sign <file.sbplugin> <private.pem>
//     adds plugin.sig to a packed plugin. Sign last: any later change to any
//     file makes an install refuse it.
//   node scripts/plugin-signing.mjs sign <folder> <private.pem>
//     writes <folder>/plugin.sig for a plugin folder the app reads in place
//     (what plugins/ and the examples are), covering the files the app reads.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const SIGNATURE = 'plugin.sig'
const ROOT_FILES = ['plugin.json', 'README.md', 'LICENSE', 'setup.json']

// The same hash as hashPluginFiles in src/lib/extensions/package.ts.
function hashFiles(files) {
  const hash = createHash('sha256')

  for (const path of Object.keys(files).sort()) {
    hash.update(`${path}\n${Buffer.byteLength(files[path])}\n`)
    hash.update(files[path])
  }

  return hash.digest('hex')
}

// The files the app reads from a plugin folder (built-in.server.ts).
function folderFiles(folder) {
  const files = {}

  const walk = (dir) => {
    for (const entry of readdirSync(join(folder, dir), {
      withFileTypes: true,
    })) {
      const path = dir ? `${dir}/${entry.name}` : entry.name

      if (entry.isDirectory()) {
        if (entry.name !== '__pycache__' && entry.name !== 'node_modules')
          walk(path)
      } else if (entry.name !== 'sheetbase-ui.js') {
        const wanted = dir.startsWith('python')
          ? entry.name.endsWith('.py')
          : dir.startsWith('ui') || ROOT_FILES.includes(path)

        if (wanted) files[path] = readFileSync(join(folder, path), 'utf8')
      }
    }
  }

  walk('')

  return files
}

const [command, a, b] = process.argv.slice(2)

if (command === 'keygen' && a) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)

  writeFileSync(
    `${a}.private.pem`,
    privateKey.export({ format: 'pem', type: 'pkcs8' }),
    { mode: 0o600 },
  )
  console.log(
    JSON.stringify({ name: a, publicKey: raw.toString('base64') }, null, 2),
  )
  console.log(
    `Private key written to ${a}.private.pem. Keep it out of the repo.`,
  )
} else if (command === 'sign' && a && b) {
  const isFolder = statSync(a).isDirectory()
  let files

  if (isFolder) {
    files = folderFiles(a)
  } else {
    files = {}

    for (const [path, bytes] of Object.entries(unzipSync(readFileSync(a))))
      if (path !== SIGNATURE && !path.endsWith('/'))
        files[path] = strFromU8(bytes)
  }

  const sha256 = hashFiles(files)
  const key = createPrivateKey(readFileSync(b))

  const publicRaw = createPublicKey(key)
    .export({ format: 'der', type: 'spki' })
    .subarray(-32)

  const keyId = createHash('sha256')
    .update(publicRaw)
    .digest('hex')
    .slice(0, 16)

  const signature = sign(
    null,
    Buffer.from(`sheetbase-plugin/1\n${sha256}`),
    key,
  ).toString('base64')

  const text = `${JSON.stringify({ format: 'sheetbase-plugin-signature/1', keyId, sha256, signature }, null, 2)}\n`

  if (isFolder) {
    writeFileSync(join(a, SIGNATURE), text)
  } else {
    const entries = Object.fromEntries(
      Object.entries(files).map(([path, body]) => [path, strToU8(body)]),
    )

    entries[SIGNATURE] = strToU8(text)
    writeFileSync(a, zipSync(entries))
  }

  console.log(`Signed ${a} (${sha256.slice(0, 12)}…)`)
} else {
  console.error(
    'Usage: plugin-signing.mjs keygen <name> | sign <file.sbplugin|folder> <private.pem>',
  )
  process.exit(1)
}
