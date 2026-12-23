#!/usr/bin/env node
// sheetbase-plugin-ui build [folder] [--no-typecheck]   type check, then build the screens in <folder>/ui-src into <folder>/ui
import { buildPluginUi } from '../build.mjs'

const args = process.argv.slice(2)
const typecheck = !args.includes('--no-typecheck')
const [command, folder = '.'] = args.filter((arg) => !arg.startsWith('--'))
if (command !== 'build') {
  console.error('Usage: sheetbase-plugin-ui build [plugin folder]')
  process.exit(command ? 2 : 0)
}
try {
  const files = await buildPluginUi({
    dir: folder,
    typecheck,
    onNotice: (note) => console.error(note),
  })
  for (const file of files) console.log(`ui/${file}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
