import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { eq } from 'drizzle-orm'

import type { DataClient } from '../data-client'
import { enableExtension, listExtensions } from './client'
import type { ExtensionWire } from './client'
import { defaultDeps, installPluginPackage } from './install.server'
import type { PluginInstallDeps } from './install.server'
import { buildPluginPackage, hashPluginFiles } from './package'
import type { PluginPackage } from './package'

export interface BuiltInPlugin {
  folder: string

  key: string
}

export const BUILT_IN_PLUGINS: readonly BuiltInPlugin[] = [
  { folder: 'sequence-tools', key: 'sequence-tools' },
  { folder: 'chemistry', key: 'chemistry' },
  { folder: 'protocols-io', key: 'protocols-io' },
  { folder: 'ontology-lookup', key: 'ontology-lookup' },
  { folder: 'results-analysis', key: 'results-analysis' },
]

const PACKAGE_ROOTS = ['python', 'ui'] as const
const ROOT_FILES = ['plugin.json', 'README.md', 'LICENSE']

export function pluginsDirectory(): string {
  return resolve(process.env.SHEETBASE_PLUGINS_DIR ?? 'plugins')
}

async function collect(
  base: string,
  relative: string,
  out: Record<string, string>,
): Promise<void> {
  const entries = await readdir(join(base, relative), { withFileTypes: true })

  for (const entry of entries) {
    const path = `${relative}/${entry.name}`

    if (entry.isDirectory()) {
      if (entry.name === '__pycache__' || entry.name === 'node_modules')
        continue
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The walk inserts each directory's files in directory order, so the checked-in package's file list stays deterministic.
      await collect(base, path, out)
    } else if (entry.isFile()) {
      if (relative.startsWith('python') && !entry.name.endsWith('.py')) continue

      if (entry.name === 'sheetbase-ui.js') continue
      out[path] = await readFile(join(base, path), 'utf8')
    }
  }
}

export async function readBuiltInPackage(
  plugin: BuiltInPlugin,
  directory: string = pluginsDirectory(),
): Promise<PluginPackage> {
  const base = join(directory, plugin.folder)
  const files: Record<string, string> = {}

  const rootFiles = await Promise.all(
    ROOT_FILES.map(async (name) => {
      try {
        return [name, await readFile(join(base, name), 'utf8')] as const
      } catch {
        return null
      }
    }),
  )

  for (const entry of rootFiles) if (entry) files[entry[0]] = entry[1]

  await Promise.all(
    PACKAGE_ROOTS.map(async (root) => {
      try {
        await collect(base, root, files)
      } catch {
        // A plugin may have no ui/ or python/ folder.
      }
    }),
  )

  const built = buildPluginPackage(files)

  return { ...built, sha256: await hashPluginFiles(files) }
}

async function storedHash(extensionId: string): Promise<string | null> {
  const [{ db }, { extensionPackages }] = await Promise.all([
    import('#/db/client.server'),
    import('#/db/schema'),
  ])

  const rows = await db
    .select({ sha256: extensionPackages.sha256 })
    .from(extensionPackages)
    .where(eq(extensionPackages.extensionId, extensionId))

  return rows[0]?.sha256 ?? null
}

export interface BuiltInResult {
  key: string
  action: 'installed' | 'updated' | 'unchanged'
}

export async function ensureBuiltInPlugins(
  client: DataClient,
  context: { workspaceId: string; userId: string },
  options: {
    deps?: PluginInstallDeps
    directory?: string
    plugins?: readonly BuiltInPlugin[]
    hashOf?: (extensionId: string) => Promise<string | null>
  } = {},
): Promise<BuiltInResult[]> {
  const deps = options.deps ?? defaultDeps()
  const hashOf = options.hashOf ?? storedHash
  const results: BuiltInResult[] = []
  const installs = await listExtensions(client)
  const byManifestId = new Map<string, ExtensionWire>()

  for (const install of installs)
    if (!byManifestId.has(install.manifest.id))
      byManifestId.set(install.manifest.id, install)

  for (const plugin of options.plugins ?? BUILT_IN_PLUGINS) {
    const pkg = await readBuiltInPackage(plugin, options.directory)

    const existing = byManifestId.get(pkg.manifest.id)

    let current: ExtensionWire | undefined = existing
    let action: BuiltInResult['action'] = 'unchanged'

    if (!existing || (await hashOf(existing.id)) !== pkg.sha256) {
      current = await installPluginPackage(deps, client, context, pkg, {
        existing,
        taken: new Set(installs.map((i) => i.key)),
        key: plugin.key,
      })
      action = existing ? 'updated' : 'installed'
    }

    if (
      current &&
      current.status !== 'enabled' &&
      (action === 'installed' || existing?.status === 'enabled')
    )
      await enableExtension(client, {
        workspaceId: context.workspaceId,
        extensionId: current.id,
      })
    results.push({ key: plugin.key, action })
  }

  return results
}
