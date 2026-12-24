import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'

import type { DataClient } from '../data-client'
import {
  BUILT_IN_PLUGINS,
  pluginsDirectory,
  readBuiltInPackage,
} from './built-in.server'
import { listExtensions } from './client'
import { describeRunnerAdds } from './runner-points'
import type { ExtensionAdds } from './runner-points'
import { checkPluginSignature } from './signing'
import type { PluginTrust, TrustedSigner } from './signing'
import { trustedSigners } from './trusted-signers.server'
import type { PluginPackage } from './package'

export type CatalogueSource = 'included' | 'example'

export interface CatalogueEntry {
  /** Stable name in the list, such as `plugins/chemistry`. */
  entry: string
  source: CatalogueSource
  id: string
  name: string
  version: string
  description: string
  author: string | null
  permissions: string[]
  adds: ExtensionAdds[]
  trust: PluginTrust
  installed: { version: string; status: string } | null
}

export function examplesDirectory(): string {
  return resolve(
    process.env.SHEETBASE_PLUGIN_EXAMPLES_DIR ?? 'sdks/plugin-python/examples',
  )
}

async function exampleFolders(directory: string): Promise<string[]> {
  try {
    return (await readdir(directory, { withFileTypes: true }))
      .filter((item) => item.isDirectory())
      .map((item) => item.name)
      .sort()
  } catch {
    return []
  }
}

async function folderList(plugins: string, examples: string) {
  const included = BUILT_IN_PLUGINS.map((plugin) => ({
    entry: `plugins/${plugin.folder}`,
    source: 'included' as const,
    directory: plugins,
    folder: plugin.folder,
  }))

  const others = await exampleFolders(examples)

  return [
    ...included,
    ...others.map((folder) => ({
      entry: `examples/${folder}`,
      source: 'example' as const,
      directory: examples,
      folder,
    })),
  ]
}

export async function readCataloguePackage(
  entry: string,
  plugins?: string,
  examples: string = examplesDirectory(),
): Promise<{ pkg: PluginPackage; source: CatalogueSource } | null> {
  const found = (
    await folderList(plugins ?? pluginsDirectory(), examples)
  ).find((item) => item.entry === entry)

  if (!found) return null

  return {
    pkg: await readBuiltInPackage(
      { folder: found.folder, key: found.folder },
      found.directory,
    ),
    source: found.source,
  }
}

export async function listCatalogue(
  client: DataClient,
  plugins?: string,
  examples: string = examplesDirectory(),
  signers: readonly TrustedSigner[] = trustedSigners(),
): Promise<CatalogueEntry[]> {
  const [installs, folders] = await Promise.all([
    listExtensions(client),
    folderList(plugins ?? pluginsDirectory(), examples),
  ])

  const entries = await Promise.all(
    folders.map(async (item): Promise<CatalogueEntry | null> => {
      try {
        const pkg = await readBuiltInPackage(
          { folder: item.folder, key: item.folder },
          item.directory,
        )

        const install = installs.find(
          (candidate) => candidate.manifest.id === pkg.manifest.id,
        )

        return {
          entry: item.entry,
          source: item.source,
          id: pkg.manifest.id,
          name: pkg.manifest.name,
          version: pkg.manifest.version,
          description: pkg.manifest.description ?? '',
          author: pkg.manifest.author ?? null,
          permissions: pkg.manifest.scopes,
          adds: describeRunnerAdds(pkg.manifest),
          trust: await checkPluginSignature(pkg.files, signers),
          installed: install
            ? { version: install.version, status: install.status }
            : null,
        }
      } catch {
        // A folder that isn't a valid plugin isn't offered.
        return null
      }
    }),
  )

  return entries.filter((item): item is CatalogueEntry => item !== null)
}
