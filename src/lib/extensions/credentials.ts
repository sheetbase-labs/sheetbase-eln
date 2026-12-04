import { and, eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'

import { hasCapability } from '#/lib/capability'
import * as schema from '#/db/schema'
import { createCredential } from '#/lib/api-credentials'
import type { CreatedCredential } from '#/lib/api-credentials'
import type { Scope } from '#/lib/api-credential-scopes'
import { emitCredentialAuditEvent } from '#/lib/credential-audit'
import { parseExtensionManifest } from './manifest'
import { extensionAuditIdentity } from './contract'
import type { ExtensionAuditIdentity } from './contract'

export type ExtensionCredentialErrorCode =
  | 'not_found'
  | 'denied'
  | 'scope_not_declared'
  | 'extension_disabled'
  | 'revoked'
  | 'expired'
  | 'insufficient_scope'

export class ExtensionCredentialError extends Error {
  readonly code: ExtensionCredentialErrorCode

  constructor(code: ExtensionCredentialErrorCode, message: string) {
    super(message)
    this.name = 'ExtensionCredentialError'
    this.code = code
  }
}

type ExtensionDb = NodePgDatabase<typeof schema>

export interface IssueExtensionCredentialInput {
  workspaceId: string
  extensionId: string

  actorRole: string
  actorUserId: string

  scopes: Scope[]
  name?: string
  expiresAt?: Date | null
}

export async function issueExtensionCredential(
  db: ExtensionDb,
  input: IssueExtensionCredentialInput,
): Promise<CreatedCredential> {
  if (!hasCapability(input.actorRole, 'extensions.manage')) {
    throw new ExtensionCredentialError(
      'denied',
      'extensions.manage is required to issue an extension credential.',
    )
  }

  if (input.scopes.length === 0) {
    throw new ExtensionCredentialError(
      'scope_not_declared',
      'An extension credential needs at least one scope.',
    )
  }

  const extension = await db.query.extensions.findFirst({
    where: and(
      eq(schema.extensions.id, input.extensionId),
      eq(schema.extensions.workspaceId, input.workspaceId),
    ),
  })

  if (!extension) {
    throw new ExtensionCredentialError('not_found', 'Extension not found.')
  }

  const manifest = parseExtensionManifest(extension.manifest)
  const declared = new Set<string>(manifest.scopes)

  for (const scope of input.scopes) {
    if (!declared.has(scope)) {
      throw new ExtensionCredentialError(
        'scope_not_declared',
        `Scope ${scope} is not declared by this extension's manifest.`,
      )
    }
  }

  return await db.transaction(async (tx) => {
    const created = await createCredential(tx, {
      workspaceId: input.workspaceId,
      createdByUserId: input.actorUserId,
      name: input.name ?? `extension:${extension.key}`,
      scopes: input.scopes,
      expiresAt: input.expiresAt ?? null,
    })

    await tx
      .update(schema.extensions)
      .set({ credentialId: created.id, updatedAt: new Date() })
      .where(eq(schema.extensions.id, extension.id))
    await emitCredentialAuditEvent(tx, {
      actorUserId: input.actorUserId,
      workspaceId: input.workspaceId,
      credentialId: created.id,
      operation: 'create',
      payload: {
        name: created.name,
        displayPrefix: created.displayPrefix,
        kind: created.kind,
      },
    })

    return created
  })
}

export interface ResolvedExtensionCall {
  workspaceId: string
  credentialId: string
  extensionId: string
  extensionKey: string
  manifestId: string
  audit: ExtensionAuditIdentity
}

export async function resolveExtensionCall(
  db: ExtensionDb,
  input: { credentialId: string; requiredScope: Scope },
): Promise<ResolvedExtensionCall> {
  const credential = await db.query.apiCredentials.findFirst({
    where: eq(schema.apiCredentials.id, input.credentialId),
  })

  if (!credential || credential.revokedAt) {
    throw new ExtensionCredentialError(
      'revoked',
      'Credential has been revoked.',
    )
  }

  if (credential.expiresAt && credential.expiresAt.getTime() <= Date.now()) {
    throw new ExtensionCredentialError('expired', 'Credential has expired.')
  }

  if (!credential.scopes.includes(input.requiredScope)) {
    throw new ExtensionCredentialError(
      'insufficient_scope',
      `Credential lacks scope: ${input.requiredScope}`,
    )
  }

  const extension = await db.query.extensions.findFirst({
    where: and(
      eq(schema.extensions.credentialId, credential.id),
      eq(schema.extensions.workspaceId, credential.workspaceId),
    ),
  })

  if (!extension) {
    throw new ExtensionCredentialError(
      'not_found',
      'Credential is not bound to an extension.',
    )
  }

  if (extension.status !== 'enabled') {
    throw new ExtensionCredentialError(
      'extension_disabled',
      'Extension is not enabled.',
    )
  }

  const manifest = parseExtensionManifest(extension.manifest)

  return {
    workspaceId: credential.workspaceId,
    credentialId: credential.id,
    extensionId: extension.id,
    extensionKey: extension.key,
    manifestId: manifest.id,
    audit: extensionAuditIdentity({
      extensionId: extension.id,
      extensionKey: extension.key,
      manifest,
    }),
  }
}
