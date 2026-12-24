import { createServerDataClient } from '../connectors/enterprise/execution.server'
import type { DataClient } from '../data-client'
import {
  realSessionAuthDeps,
  requestErrorResponse,
  resolvePersonalAuth,
} from '../request-auth'
import type { SessionAuthDeps } from '../request-auth'
import { installExtension, listExtensions, updateExtension } from './client'
import type { ExtensionWire } from './client'
import {
  PluginPackageError,
  PLUGIN_MAX_ARCHIVE_BYTES,
  readPluginPackage,
} from './package'
import type { PluginPackage } from './package'
import { looksPrivateHost } from './remote-config'
import { checkPluginSignature } from './signing'
import type { PluginTrust } from './signing'
import { signersFor } from './trust.server'
import { describeRunnerAdds } from './runner-points'
import { PLUGIN_SETUP_FILE } from './setup'
import { SETUP_SECTIONS, previewLabSetup } from '../setup-file'
import type { SetupPreview, SetupSection } from '../setup-file'
import type { JsonObject } from '../workspace-admin'
import type { ExtensionAdds } from './runner-points'
import {
  databaseStore,
  ensureEnvironment,
  runnerEnvironments,
} from './runtime-settings.server'
import type { EnvironmentRunner, RuntimeStore } from './runtime-settings.server'

export interface PluginInstallDeps {
  auth: SessionAuthDeps
  makeClient: (token: string) => DataClient

  savePackage: (input: {
    workspaceId: string
    extensionId: string
    userId: string
    pkg: PluginPackage
  }) => Promise<{ remoteSecret: string | null } | void>

  runtime?: { store: RuntimeStore; runner: EnvironmentRunner }
}

export interface PluginSetupSummary {
  items: { section: SetupSection; key: string; label: string }[]

  // What the lab would get now, compared with this workspace. Null when the
  // person checking cannot edit record types and sheets.
  preview: SetupPreview | null
}

export interface PluginCheckResult {
  id: string
  name: string
  version: string
  description: string
  author: string | null
  permissions: string[]
  adds: ExtensionAdds[]
  fileCount: number
  size: number
  sha256: string

  python: { requirements: string[]; network: string[] }

  /** The outside address the plugin runs at, which the administrator approves. */
  remote: { url: string; host: string; private: boolean } | null

  existing: { key: string; version: string; status: string } | null

  changes: { added: string[]; removed: string[] }
  examples: number

  hasUi: boolean

  setup: PluginSetupSummary | null

  /** Who signed it and whether it is unchanged. A refused one never gets here. */
  trust: PluginTrust
}

const sum = (adds: ExtensionAdds[]) =>
  adds.flatMap((add) => add.items.map((item) => `${add.point}:${item.id}`))

export function describePlugin(
  pkg: PluginPackage,
  existing: ExtensionWire | undefined,
  trust: PluginTrust = { state: 'unsigned' },
): PluginCheckResult {
  const adds = describeRunnerAdds(pkg.manifest)
  const before = existing ? sum(describeRunnerAdds(existing.manifest)) : []
  const after = sum(adds)
  const beforeIds = new Set(before)
  const afterIds = new Set(after)

  return {
    id: pkg.manifest.id,
    name: pkg.manifest.name,
    version: pkg.manifest.version,
    description: pkg.manifest.description ?? '',
    author: pkg.manifest.author ?? null,
    permissions: pkg.manifest.scopes,
    python: {
      requirements: pkg.manifest.python?.requirements ?? [],
      network: pkg.manifest.python?.network ?? [],
    },
    remote: pkg.manifest.remote
      ? {
          url: pkg.manifest.remote.url,
          host: new URL(pkg.manifest.remote.url).host,
          private: looksPrivateHost(new URL(pkg.manifest.remote.url).hostname),
        }
      : null,
    adds,
    fileCount: Object.keys(pkg.files).length,
    size: pkg.size,
    sha256: pkg.sha256,
    existing: existing
      ? {
          key: existing.key,
          version: existing.version,
          status: existing.status,
        }
      : null,
    changes: {
      added: after.filter((item) => !beforeIds.has(item)),
      removed: before.filter((item) => !afterIds.has(item)),
    },
    examples: pkg.examples.length,
    hasUi: Object.keys(pkg.files).some((name) => name.startsWith('ui/')),
    setup: describeSetup(pkg),
    trust,
  }
}

export function packageSetup(pkg: PluginPackage): JsonObject | null {
  if (!(PLUGIN_SETUP_FILE in pkg.files)) return null

  // SAFETY: buildPluginPackage checked this is a sheetbase-setup document.
  return JSON.parse(pkg.files[PLUGIN_SETUP_FILE]) as JsonObject
}

function describeSetup(pkg: PluginPackage): PluginSetupSummary | null {
  const setup = packageSetup(pkg)

  if (!setup) return null

  // SAFETY: checkPluginSetup accepted contents as lists of keyed objects.
  const contents = setup.contents as Record<
    string,
    { key: string; name?: string; label?: string }[]
  >

  return {
    preview: null,
    items: SETUP_SECTIONS.flatMap((section) =>
      (contents[section] ?? []).map((item) => ({
        section,
        key: item.key,
        label: item.name ?? item.label ?? item.key,
      })),
    ),
  }
}

export function pluginKeyFor(
  manifestId: string,
  taken: ReadonlySet<string>,
): string {
  const base = (manifestId.split('.').at(-1) ?? 'plugin').slice(0, 44)

  if (!taken.has(base)) return base

  for (let n = 2; n < 100; n += 1)
    if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
  throw new Error('No free name for this plugin.')
}

export async function handlePluginInstall(
  request: Request,
  deps: PluginInstallDeps = defaultDeps(),
): Promise<Response> {
  if (request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use POST.')

  const auth = await resolvePersonalAuth(
    request.headers,
    'admin:write',
    deps.auth,
  )

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth
  const client = deps.makeClient(context.token)

  try {
    await client.rpc('require_capability', {
      p_workspace_id: context.workspaceId,
      p_capability: 'extensions.manage',
    })
  } catch {
    return requestErrorResponse(
      403,
      'forbidden',
      'Only an owner or administrator can install plugins.',
    )
  }

  const url = new URL(request.url)
  const mode = url.searchParams.get('mode') === 'install' ? 'install' : 'check'
  const declared = Number(request.headers.get('content-length') ?? 0)

  if (declared > PLUGIN_MAX_ARCHIVE_BYTES)
    return requestErrorResponse(
      413,
      'too_large',
      'That file is too large to be a plugin.',
    )
  const bytes = new Uint8Array(await request.arrayBuffer())
  let pkg: PluginPackage

  try {
    pkg = await readPluginPackage(bytes)
  } catch (error) {
    if (error instanceof PluginPackageError)
      return Response.json(
        {
          error: {
            code: 'invalid_package',
            message: error.message,
            problems: error.errors,
          },
        },
        { status: 400 },
      )
    throw error
  }

  return respondToPackage(pkg, { url, mode, deps, client, context })
}

/** Checks a package, or installs it, and answers as the install route does. */
export async function respondToPackage(
  pkg: PluginPackage,
  {
    url,
    mode,
    deps,
    client,
    context,
  }: {
    url: URL
    mode: 'check' | 'install'
    deps: PluginInstallDeps
    client: DataClient
    context: { workspaceId: string; userId: string }
  },
): Promise<Response> {
  const trust = await checkPluginSignature(
    pkg.files,
    (await signersFor(client)).signers,
  )

  if (trust.state === 'refused')
    return Response.json(
      {
        error: {
          code: 'signature_refused',
          message: trust.message,
          problems: [trust.message],
        },
      },
      { status: 400 },
    )

  const installs = await listExtensions(client)

  const existing = installs.find(
    (install) => install.manifest.id === pkg.manifest.id,
  )

  const summary = describePlugin(pkg, existing, trust)
  const setup = packageSetup(pkg)

  if (summary.setup && setup) {
    // Compared with this workspace, so an update shows what its setup changed.
    summary.setup.preview = await previewLabSetup(client, setup).catch(
      () => null,
    )
  }

  if (mode === 'check') return Response.json({ plugin: summary })

  if (url.searchParams.get('acknowledge') !== '1')
    return requestErrorResponse(
      400,
      'not_acknowledged',
      'Say that you have read what this plugin does and trust it before installing.',
    )
  let installed: ExtensionWire
  let remoteSecret: string | null = null

  try {
    installed = await installPluginPackage(deps, client, context, pkg, {
      existing,
      taken: new Set(installs.map((i) => i.key)),
      onRemoteSecret: (secret) => {
        remoteSecret = secret
      },
    })
  } catch (error) {
    return requestErrorResponse(
      409,
      'install_refused',
      error instanceof Error
        ? error.message
        : 'The plugin could not be installed.',
    )
  }

  // The signing key is shown here, once. Only a sealed copy is kept.
  return Response.json({ plugin: summary, extension: installed, remoteSecret })
}

export async function installPluginPackage(
  deps: PluginInstallDeps,
  client: DataClient,
  context: { workspaceId: string; userId: string },
  pkg: PluginPackage,
  options: {
    existing: ExtensionWire | undefined
    taken: ReadonlySet<string>

    key?: string

    /** Called with a new signing key when the plugin has an outside address. */
    onRemoteSecret?: (secret: string) => void
  },
): Promise<ExtensionWire> {
  const { existing } = options

  const installed = existing
    ? await updateExtension(client, {
        workspaceId: context.workspaceId,
        extensionId: existing.id,
        name: pkg.manifest.name,
        version: pkg.manifest.version,
        source: pkg.manifest.source,
        manifest: pkg.manifest,
        acknowledgeUntrusted: true,
      })
    : await installExtension(client, {
        workspaceId: context.workspaceId,
        key: options.key ?? pluginKeyFor(pkg.manifest.id, options.taken),
        name: pkg.manifest.name,
        version: pkg.manifest.version,
        source: pkg.manifest.source,
        manifest: pkg.manifest,
        acknowledgeUntrusted: true,
      })

  const saved = await deps.savePackage({
    workspaceId: context.workspaceId,
    extensionId: installed.id,
    userId: context.userId,
    pkg,
  })

  if (saved?.remoteSecret) options.onRemoteSecret?.(saved.remoteSecret)

  const runtime = deps.runtime

  if (runtime) {
    const row = await runtime.store.load(context.workspaceId, installed.id)

    if (row)
      await ensureEnvironment(
        { store: runtime.store, runner: runtime.runner },
        context.workspaceId,
        row,
      ).catch(() => undefined)
  }

  return installed
}

export function defaultDeps(): PluginInstallDeps {
  return {
    auth: realSessionAuthDeps,
    makeClient: createServerDataClient,
    runtime: { store: databaseStore(), runner: runnerEnvironments },
    savePackage: async ({ workspaceId, extensionId, userId, pkg }) => {
      const [{ db }, { extensionPackages }, { eq }, { planRemoteSave }] =
        await Promise.all([
          import('#/db/client.server'),
          import('#/db/schema'),
          import('drizzle-orm'),
          import('./remote-runtime.server'),
        ])

      const before = (
        await db
          .select({
            url: extensionPackages.remoteUrl,
            sealedSecret: extensionPackages.remoteSecret,
            allowPrivate: extensionPackages.remoteAllowPrivate,
          })
          .from(extensionPackages)
          .where(eq(extensionPackages.extensionId, extensionId))
      ).at(0)

      const remote = planRemoteSave(before ?? null, pkg.manifest.remote?.url)

      const kept = {
        remoteUrl: remote.stored.url,
        remoteSecret: remote.stored.sealedSecret,
        remoteAllowPrivate: remote.stored.allowPrivate,
      }

      await db
        .insert(extensionPackages)
        .values({
          extensionId,
          workspaceId,
          sha256: pkg.sha256,
          size: pkg.size,
          files: pkg.files,
          requirements: pkg.manifest.python?.requirements ?? [],
          networkHosts: pkg.manifest.python?.network ?? [],
          uploadedByUserId: userId,
          ...kept,
        })
        .onConflictDoUpdate({
          target: extensionPackages.extensionId,

          set: {
            sha256: pkg.sha256,
            size: pkg.size,
            files: pkg.files,
            requirements: pkg.manifest.python?.requirements ?? [],
            networkHosts: pkg.manifest.python?.network ?? [],
            uploadedByUserId: userId,
            updatedAt: new Date(),
            ...kept,
          },
        })

      return { remoteSecret: remote.newSecret }
    },
  }
}
