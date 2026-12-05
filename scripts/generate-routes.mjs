import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const ROUTE_TREE = 'src/routeTree.gen.ts'
const MARKER = "declare module '@tanstack/react-start'"

const BLOCK = `
import type { getRouter } from './router.tsx'
import type { startInstance } from './start.ts'
declare module '@tanstack/react-start' {
  interface Register {
    ssr: true
    router: Awaited<ReturnType<typeof getRouter>>
    config: Awaited<ReturnType<typeof startInstance.getOptions>>
  }
}
`

const generator = 'node_modules/.bin/tsr'

console.log(`$ ${generator} generate`)

execFileSync(generator, ['generate'], { stdio: 'inherit' })

const generated = readFileSync(ROUTE_TREE, 'utf8')

if (generated.includes(MARKER)) {
  console.log('route tree already carries the SSR registration block')
} else {
  const trimmed = generated.replace(/\s*$/, '')
  writeFileSync(ROUTE_TREE, `${trimmed}\n${BLOCK}`)
  console.log('restored the SSR registration block stripped by tsr generate')
}
