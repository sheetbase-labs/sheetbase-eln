// @vitest-environment node
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { buildPluginPackage } from './package'
import {
  PLUGIN_REFERENCE_PATH,
  PLUGIN_SCHEMA_PATH,
  renderPluginReference,
  renderPluginSchema,
} from './plugin-reference'
import { renderKitReference } from './plugin-reference-text'
import { buildPluginJsonSchema, POINT_SUMMARIES } from './plugin-schema'
import { EXTENSION_SWITCH_POINTS } from './points'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

// `pnpm plugins:generate` runs this file with the switch on and it rewrites
// the generated files instead of comparing with them.
const writing = process.env.PLUGINS_GENERATE === '1'

const schema = z.fromJSONSchema(buildPluginJsonSchema())

const manifestJson = z.looseObject({})

type ManifestJson = z.infer<typeof manifestJson>

function manifests(): Array<{ path: string; json: ManifestJson }> {
  const roots = ['plugins', 'sdks/plugin-python/examples']

  return roots.flatMap((root) =>
    readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const path = `${root}/${entry.name}/plugin.json`

        try {
          return [
            {
              path,
              json: manifestJson.parse(JSON.parse(readFileSync(path, 'utf8'))),
            },
          ]
        } catch {
          return []
        }
      }),
  )
}

describe('plugin.json schema', () => {
  it('is the app’s checks as they stand: run `pnpm plugins:generate` after changing a plugin point', async () => {
    if (writing) writeFileSync(PLUGIN_SCHEMA_PATH, await renderPluginSchema())

    expect(readFileSync(PLUGIN_SCHEMA_PATH, 'utf8')).toBe(
      await renderPluginSchema(),
    )
  })

  it('has an entry shape and a summary for every point the app takes', () => {
    const top = z
      .looseObject({
        properties: z.looseObject({
          provides: z.looseObject({ properties: z.looseObject({}) }),
        }),
      })
      .parse(buildPluginJsonSchema())

    expect(Object.keys(top.properties.provides.properties).sort()).toEqual(
      [...EXTENSION_SWITCH_POINTS].sort(),
    )

    for (const point of EXTENSION_SWITCH_POINTS)
      expect(POINT_SUMMARIES[point], point).toBeTruthy()
  })

  it('accepts every plugin that ships in this repository', () => {
    const found = manifests()

    expect(found.length).toBeGreaterThan(10)

    for (const { path, json } of found) {
      const result = schema.safeParse(json)

      expect(
        result.success ? [] : result.error.issues.slice(0, 3),
        path,
      ).toEqual([])
    }
  })

  it('agrees with the app: a manifest the schema refuses, the package check refuses too', () => {
    const base = manifests().find((entry) =>
      entry.path.endsWith('examples/cell-count/plugin.json'),
    )

    if (!base) throw new Error('cell-count example is missing')

    const broken: ManifestJson[] = [
      { ...base.json, version: '1' },
      { ...base.json, id: 'cellcount' },
      { ...base.json, permissions: ['everything:all'] },
      { ...base.json, nonsense: true },
      { ...base.json, provides: { 'no-such-point': [] } },
    ]

    for (const json of broken) {
      expect(schema.safeParse(json).success, JSON.stringify(json)).toBe(false)
      expect(() =>
        buildPluginPackage({ 'plugin.json': JSON.stringify(json) }),
      ).toThrow()
    }
  })
})

describe('docs/api/plugin-reference.md', () => {
  it('is the app as it stands: run `pnpm plugins:generate` after changing a point, a tool or a scope', async () => {
    const text = await renderPluginReference()

    if (writing) writeFileSync(PLUGIN_REFERENCE_PATH, text)

    expect(readFileSync(PLUGIN_REFERENCE_PATH, 'utf8')).toBe(text)
  })

  it('names every point and leaves the tool tables to the kit', async () => {
    const text = await renderPluginReference()

    for (const point of EXTENSION_SWITCH_POINTS)
      expect(text, point).toContain(`\`${point}\``)

    expect(text).not.toContain('| Tool |')
  })

  it('has the table of tools and the scope each needs in the kit’s copy', async () => {
    const text = await renderKitReference()

    expect(text).toMatch(/`sheetbase\.search`[^\n]*`projects:read`/)
    expect(text).toContain('### Lab actions')
  })
})
