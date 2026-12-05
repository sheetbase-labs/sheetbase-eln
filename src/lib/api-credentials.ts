import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { and, eq, sql } from 'drizzle-orm'
import { SignJWT } from 'jose'
import { z } from 'zod'

import type * as schema from '#/db/schema'
import { apiCredentials, workspaceMemberships } from '#/db/schema'
import { VALID_SCOPES, isValidScope } from '#/lib/api-credential-scopes'
import type { Scope } from '#/lib/api-credential-scopes'
import { createCredentialRateLimiter } from '#/lib/credential-rate-limit'
import { hmacKey } from '#/lib/hmac-key'

export const MAX_CREDENTIAL_LIFETIME_DAYS = 90

export type { Scope } from '#/lib/api-credential-scopes'

export {
  isValidScope,
  SCOPE_GROUPS,
  VALID_SCOPES,
} from '#/lib/api-credential-scopes'

export type Db = NodePgDatabase<typeof schema>

export type CredentialKind = 'service' | 'personal'

const credentialKindSchema = z.enum(['service', 'personal'])
const credentialScopesSchema = z.array(z.enum(VALID_SCOPES))

export interface CreatedCredential {
  id: string

  secret: string
  displayPrefix: string
  name: string
  scopes: Scope[]
  kind: CredentialKind
}

export interface CredentialRecord {
  id: string
  workspaceId: string
  kind: CredentialKind
  displayPrefix: string
  name: string
  scopes: Scope[]
  createdAt: Date
  lastUsedAt: Date | null
  revokedAt: Date | null
  expiresAt: Date | null
  refusalCount: number
  lastRefusedAt: Date | null
  expired: boolean
  unusedDays: number | null
  needsReplacement: boolean
  createdByUserId: string
}

function generatePrefix(): string {
  return randomBytes(4).toString('hex')
}

function generateSecret(): string {
  return randomBytes(16).toString('hex')
}

export function hashSecret(prefix: string, secret: string): string {
  return createHash('sha256').update(`${prefix}:${secret}`).digest('hex')
}

export function buildCredentialString(prefix: string, secret: string): string {
  return `sb_${prefix}_${secret}`
}

export function parseCredentialString(
  raw: string,
): { prefix: string; secret: string } | null {
  const match = /^sb_([0-9a-f]{8})_([0-9a-f]{32})$/.exec(raw)

  if (!match) return null

  return { prefix: match[1], secret: match[2] }
}

function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)

  if (ab.length !== bb.length) return false

  return timingSafeEqual(ab, bb)
}

function assertIssuableScopes(scopes: readonly string[]): Scope[] {
  if (scopes.length === 0) {
    throw new CredentialError(
      'invalid_scope',
      'At least one scope is required.',
    )
  }

  const issued: Scope[] = []

  for (const scope of scopes) {
    if (!isValidScope(scope)) {
      throw new CredentialError('invalid_scope', `Unknown scope: ${scope}`)
    }

    issued.push(scope)
  }

  return issued
}

export async function createCredential(
  db: Db,
  input: {
    workspaceId: string
    createdByUserId: string
    name: string
    scopes: readonly string[]
    expiresAt?: Date | null
    kind?: CredentialKind
  },
): Promise<CreatedCredential> {
  const name = input.name.trim()

  if (!name) {
    throw new Error('Name is required.')
  }

  const kind: CredentialKind = input.kind ?? 'service'
  const scopes = assertIssuableScopes(input.scopes)
  const expiresAt = input.expiresAt ?? null

  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    throw new CredentialError('expired', 'Expiry must be in the future.')
  }

  if (
    expiresAt &&
    expiresAt.getTime() > Date.now() + MAX_CREDENTIAL_LIFETIME_DAYS * 86_400_000
  ) {
    throw new CredentialError(
      'expiry_too_long',
      'A token may not live longer than 90 days.',
    )
  }

  return await db.transaction(async (tx) => {
    let prefix = generatePrefix()
    const secret = generateSecret()

    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = await tx.query.apiCredentials.findFirst({
        where: eq(apiCredentials.displayPrefix, prefix),
      })

      if (!existing) break
      prefix = generatePrefix()
    }

    const [row] = await tx
      .insert(apiCredentials)
      .values({
        workspaceId: input.workspaceId,
        kind,
        displayPrefix: prefix,
        secretHash: hashSecret(prefix, secret),
        name,
        scopes,
        createdByUserId: input.createdByUserId,
        expiresAt,
      })
      .returning({ id: apiCredentials.id })

    return {
      id: row.id,
      secret: buildCredentialString(prefix, secret),
      displayPrefix: prefix,
      name,
      scopes,
      kind,
    }
  })
}

export async function listCredentials(
  db: Db,
  workspaceId: string,
): Promise<CredentialRecord[]> {
  const rows = await db.query.apiCredentials.findMany({
    where: eq(apiCredentials.workspaceId, workspaceId),
    orderBy: (table, { desc }) => [desc(table.createdAt)],
  })

  const now = Date.now()

  return rows.map((row) => {
    const expired = row.expiresAt !== null && row.expiresAt.getTime() <= now

    const unusedDays = row.lastUsedAt
      ? Math.floor((now - row.lastUsedAt.getTime()) / 86_400_000)
      : null

    return {
      id: row.id,
      workspaceId: row.workspaceId,
      kind: credentialKindSchema.parse(row.kind),
      displayPrefix: row.displayPrefix,
      name: row.name,
      scopes: credentialScopesSchema.parse(row.scopes),
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
      expiresAt: row.expiresAt,
      refusalCount: row.refusalCount,
      lastRefusedAt: row.lastRefusedAt,
      expired,
      unusedDays,

      needsReplacement:
        row.revokedAt === null &&
        ((expired && row.refusalCount > 0) ||
          (unusedDays !== null && unusedDays >= 30)),
      createdByUserId: row.createdByUserId,
    }
  })
}

export async function revokeCredential(
  db: Db,
  input: {
    workspaceId: string
    credentialId: string
  },
): Promise<void> {
  await db
    .update(apiCredentials)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(apiCredentials.id, input.credentialId),
        eq(apiCredentials.workspaceId, input.workspaceId),
      ),
    )
}

export async function rotateCredential(
  db: Db,
  input: {
    workspaceId: string
    credentialId: string
    createdByUserId: string
  },
): Promise<CreatedCredential> {
  return await db.transaction(async (tx) => {
    const existing = await tx.query.apiCredentials.findFirst({
      where: and(
        eq(apiCredentials.id, input.credentialId),
        eq(apiCredentials.workspaceId, input.workspaceId),
      ),
    })

    if (!existing) {
      throw new CredentialError('invalid_credential', 'Credential not found.')
    }

    if (existing.revokedAt) {
      throw new CredentialError('revoked', 'Credential has been revoked.')
    }

    if (existing.expiresAt && existing.expiresAt.getTime() <= Date.now()) {
      throw new CredentialError('expired', 'Credential has expired.')
    }

    const scopes = assertIssuableScopes(existing.scopes)

    const created = await createCredential(tx, {
      workspaceId: input.workspaceId,
      createdByUserId: input.createdByUserId,
      name: existing.name,
      scopes,
      expiresAt: existing.expiresAt,
      kind: credentialKindSchema.parse(existing.kind),
    })

    await revokeCredential(tx, {
      workspaceId: input.workspaceId,
      credentialId: existing.id,
    })

    return created
  })
}

export type ExchangeErrorCode =
  | 'invalid_credential'
  | 'revoked'
  | 'expired'
  | 'expiry_too_long'
  | 'insufficient_scope'
  | 'rate_limited'

export class CredentialError extends Error {
  readonly code: ExchangeErrorCode | 'invalid_scope'
  constructor(code: ExchangeErrorCode | 'invalid_scope', message: string) {
    super(message)
    this.name = 'CredentialError'
    this.code = code
  }
}

const credentialRateLimiter = createCredentialRateLimiter()

function checkRateLimit(prefix: string): void {
  if (credentialRateLimiter.isLocked(prefix)) {
    throw new CredentialError('rate_limited', 'Too many attempts. Try later.')
  }
}

function recordFailure(prefix: string): void {
  credentialRateLimiter.recordFailure(prefix)
}

function clearRateLimit(prefix: string): void {
  credentialRateLimiter.clear(prefix)
}

export interface ExchangeDeps {
  mintToken: (input: {
    workspaceId: string
    credentialId: string
    scopes: Scope[]

    kind: CredentialKind

    userId?: string
  }) => Promise<string>
}

export interface VerifiedCredential {
  id: string
  workspaceId: string
  kind: CredentialKind
  createdByUserId: string
  scopes: Scope[]
}

export async function verifyCredential(
  db: Db,
  rawSecret: string,
  requiredScopes: readonly string[] = [],
): Promise<VerifiedCredential> {
  const parsed = parseCredentialString(rawSecret)

  if (!parsed) {
    throw new CredentialError('invalid_credential', 'Invalid credential.')
  }

  const requested =
    requiredScopes.length > 0 ? assertIssuableScopes(requiredScopes) : []

  checkRateLimit(parsed.prefix)

  const row = await db.query.apiCredentials.findFirst({
    where: eq(apiCredentials.displayPrefix, parsed.prefix),
  })

  const expectedHash = row?.secretHash ?? hashSecret(parsed.prefix, 'no-such')

  if (
    !row ||
    !constantTimeEqual(hashSecret(parsed.prefix, parsed.secret), expectedHash)
  ) {
    recordFailure(parsed.prefix)
    throw new CredentialError('invalid_credential', 'Invalid credential.')
  }

  if (row.revokedAt) {
    throw new CredentialError('revoked', 'Credential has been revoked.')
  }

  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    await db
      .update(apiCredentials)
      .set({
        refusalCount: sql`${apiCredentials.refusalCount} + 1`,
        lastRefusedAt: new Date(),
      })
      .where(eq(apiCredentials.id, row.id))
    throw new CredentialError('expired', 'Credential has expired.')
  }

  if (row.kind === 'personal') {
    const member = await db.query.workspaceMemberships.findFirst({
      where: and(
        eq(workspaceMemberships.userId, row.createdByUserId),
        eq(workspaceMemberships.workspaceId, row.workspaceId),
      ),
    })

    if (!member || member.suspendedAt) {
      throw new CredentialError(
        'revoked',
        'Credential is not currently usable.',
      )
    }
  }

  const grantedScopes = new Set(row.scopes)

  for (const required of requested) {
    if (!grantedScopes.has(required)) {
      throw new CredentialError(
        'insufficient_scope',
        `Credential lacks scope: ${required}`,
      )
    }
  }

  try {
    await db
      .update(apiCredentials)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiCredentials.id, row.id))
  } catch {
    // ignore
  }

  clearRateLimit(parsed.prefix)

  return {
    id: row.id,
    workspaceId: row.workspaceId,
    kind: credentialKindSchema.parse(row.kind),
    createdByUserId: row.createdByUserId,
    scopes: credentialScopesSchema.parse(row.scopes),
  }
}

export async function exchangeCredential(
  db: Db,
  rawSecret: string,
  requiredScopes: readonly string[],
  deps: ExchangeDeps,
): Promise<string> {
  const requested = assertIssuableScopes(requiredScopes)
  const verified = await verifyCredential(db, rawSecret, requested)

  return deps.mintToken({
    workspaceId: verified.workspaceId,
    credentialId: verified.id,
    scopes: requested,
    kind: verified.kind,
    userId: verified.kind === 'personal' ? verified.createdByUserId : undefined,
  })
}

export async function mintApiClientToken(
  secret: string,
  input: {
    workspaceId: string
    credentialId: string
    scopes: Scope[]
    ttlSeconds?: number
  },
): Promise<string> {
  const ttl = input.ttlSeconds ?? 300

  return await new SignJWT({
    workspace_id: input.workspaceId,
    credential_id: input.credentialId,
    scopes: input.scopes,
    role: 'api_client',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(await hmacKey(secret, 'sign'))
}

export async function mintPersonalApiToken(
  secret: string,
  input: {
    workspaceId: string
    credentialId: string
    userId: string
    scopes: Scope[]
    ttlSeconds?: number
  },
): Promise<string> {
  const ttl = input.ttlSeconds ?? 300

  return await new SignJWT({
    sub: input.userId,
    workspace_id: input.workspaceId,
    credential_id: input.credentialId,
    scopes: input.scopes,
    kind: 'personal',
    role: 'authenticated',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(await hmacKey(secret, 'sign'))
}

export async function isWorkspaceOwner(
  db: Db,
  userId: string,
  workspaceId: string,
): Promise<boolean> {
  const membership = await db.query.workspaceMemberships.findFirst({
    where: and(
      eq(workspaceMemberships.userId, userId),
      eq(workspaceMemberships.workspaceId, workspaceId),
    ),
  })

  return membership?.role === 'owner' && !membership.suspendedAt
}

export async function isWorkspaceMember(
  db: Db,
  userId: string,
  workspaceId: string,
): Promise<boolean> {
  const membership = await db.query.workspaceMemberships.findFirst({
    where: and(
      eq(workspaceMemberships.userId, userId),
      eq(workspaceMemberships.workspaceId, workspaceId),
    ),
  })

  return Boolean(membership && !membership.suspendedAt)
}
