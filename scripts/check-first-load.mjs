// Fails when the scripts a first visit preloads grow past a budget.
// Reads the root route's preload list from the production build's manifest,
// the same list the server writes into the page head. Run after `pnpm build`.
import { readFileSync, readdirSync } from 'node:fs'
import { brotliCompressSync } from 'node:zlib'

const MAX_FILES = 140
const MAX_BROTLI_KB = 900

const server = '.output/server'

const manifest = readdirSync(server).find((f) =>
  f.startsWith('_tanstack-start-manifest'),
)

if (!manifest) {
  console.error('No build manifest in .output/server: run pnpm build first.')
  process.exit(1)
}

const text = readFileSync(`${server}/${manifest}`, 'utf8')
const start = text.indexOf('preloads: [')
const end = text.indexOf(']', start)

const files = [...text.slice(start, end).matchAll(/assets\/([^"]+\.js)/g)].map(
  (m) => m[1],
)

const brotliKb = Math.round(
  files.reduce(
    (sum, f) =>
      sum +
      brotliCompressSync(readFileSync(`.output/public/assets/${f}`)).length,
    0,
  ) / 1024,
)

console.log(
  `First visit preloads ${files.length} scripts, ${brotliKb} KB brotli (budget ${MAX_FILES} files, ${MAX_BROTLI_KB} KB).`,
)

if (files.length > MAX_FILES || brotliKb > MAX_BROTLI_KB) {
  console.error(
    'The first visit got heavier. A route file that imports its page (or a helper a page uses) puts that page in the entry: move the page to a `-*-page.tsx` file loaded with lazyRouteComponent, or check LAZY_GROUPS in vite.config.ts.',
  )
  process.exit(1)
}
