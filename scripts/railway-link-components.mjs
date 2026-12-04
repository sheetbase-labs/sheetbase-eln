import { readFileSync, writeFileSync } from 'node:fs'

const packagesDir = process.argv[2]

if (!packagesDir) {
  process.stderr.write('usage: railway-link-components.mjs <packages-dir>\n')
  process.exit(1)
}

const names = ['advanced-search', 'explorer', 'shared', 'table']
const link = (name) => `link:${packagesDir}/${name}`

let manifest = readFileSync('package.json', 'utf8')
let lockfile = readFileSync('pnpm-lock.yaml', 'utf8')

for (const name of names) {
  const pattern = new RegExp(`("@sheetbase-labs/sheetbase-${name}": )"[^"]+"`)

  if (!pattern.test(manifest)) throw new Error(`package.json lacks ${name}`)
  manifest = manifest.replace(pattern, `$1"${link(name)}"`)

  const importer = new RegExp(
    `(      '@sheetbase-labs/sheetbase-${name}':\\n        specifier: )[^\\n]+\\n        version: [^\\n]+\\n`,
  )

  if (!importer.test(lockfile)) throw new Error(`pnpm-lock.yaml lacks ${name}`)
  lockfile = lockfile.replace(
    importer,
    `$1${link(name)}\n        version: ${link(name)}\n`,
  )
}

lockfile = lockfile.replace(
  /\n {2}'@sheetbase-labs\/[^\n]*:\n(?: {4}[^\n]*\n| {6}[^\n]*\n)*/g,
  '\n',
)

const workspace = readFileSync('pnpm-workspace.yaml', 'utf8')
  .split('\n')
  .filter((line) => !line.includes('@sheetbase-labs/'))
  .join('\n')

writeFileSync('pnpm-workspace.yaml', workspace)

writeFileSync('package.json', manifest)

writeFileSync('pnpm-lock.yaml', lockfile)
