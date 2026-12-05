import { resolve } from 'node:path'

import { runnerImport } from 'vite'

const VIRTUAL = 'virtual:sheetbase-copy/'
const RESOLVED = `\0${VIRTUAL}`
const KEY_START = /['"`]([a-zA-Z]+)\.([a-zA-Z0-9_]+)(?![a-zA-Z0-9_])/g
const SCRIPT = /\.[cm]?[jt]sx?$/

export function sectionsIn(code, known) {
  const used = new Set()

  for (const match of code.matchAll(KEY_START)) {
    const name = `${match[1]}.${match[2]}`

    if (known.has(name)) used.add(name)
  }

  return used
}

export function copySplit() {
  const root = resolve('src')
  const catalogueIndex = resolve('src/copy/en/index.ts')
  const copyDir = resolve('src/copy')

  const sections = new Map()

  let common = {}

  return {
    name: 'sheetbase:copy-split',
    apply: 'build',

    applyToEnvironment(environment) {
      return environment.name === 'client'
    },
    async buildStart() {
      const { module } = await runnerImport(catalogueIndex)

      sections.clear()

      for (const [namespace, tree] of Object.entries(module.en)) {
        if (namespace === 'common') {
          common = tree
          continue
        }

        for (const [section, value] of Object.entries(tree))
          sections.set(`${namespace}.${section}`, value)
      }
    },

    resolveId(id) {
      return id.startsWith(VIRTUAL) ? `\0${id}` : null
    },

    load(id) {
      if (id === catalogueIndex)
        return `export const en = { common: ${JSON.stringify(common)} }`

      if (!id.startsWith(RESOLVED)) return null
      const name = id.slice(RESOLVED.length)
      const [namespace, section] = name.split('.')

      return [
        `import { en } from ${JSON.stringify(catalogueIndex)}`,
        `const area = en[${JSON.stringify(namespace)}] || (en[${JSON.stringify(namespace)}] = {})`,
        `area[${JSON.stringify(section)}] = ${JSON.stringify(sections.get(name))}`,
      ].join('\n')
    },

    transform(code, id) {
      const file = id.split('?')[0]

      if (!file.startsWith(root) || file.startsWith(copyDir)) return null

      if (!SCRIPT.test(file) || file.endsWith('copy.gen.ts')) return null
      const used = sectionsIn(code, sections)

      if (used.size === 0) return null

      const imports = [...used]
        .map((name) => `import ${JSON.stringify(VIRTUAL + name)}`)
        .join(';')

      return { code: `${code}\n;${imports}`, map: null }
    },
  }
}
