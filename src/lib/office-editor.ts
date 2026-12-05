import { SignJWT, jwtVerify } from 'jose'
import { z } from 'zod'

import { hmacKey } from './hmac-key'

const EDITABLE_EXTENSIONS = [
  'docx',
  'doc',
  'odt',
  'xlsx',
  'xls',
  'ods',
  'pptx',
  'ppt',
  'odp',
] as const

export type EditableExtension = (typeof EDITABLE_EXTENSIONS)[number]

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')

  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

const editableExtensionSchema = z.enum(EDITABLE_EXTENSIONS)

export function editableExtension(name: string): EditableExtension | null {
  const ext = editableExtensionSchema.safeParse(fileExtension(name))

  return ext.success ? ext.data : null
}

export interface OfficeEditorConfig {
  editorUrl: string

  wopiHostUrl: string
}

export function officeEditorConfig(env: {
  OFFICE_EDITOR_URL?: string
  OFFICE_EDITOR_WOPI_HOST_URL?: string
  BETTER_AUTH_URL: string
}): OfficeEditorConfig | null {
  if (!env.OFFICE_EDITOR_URL) return null

  return {
    editorUrl: env.OFFICE_EDITOR_URL.replace(/\/+$/, ''),
    wopiHostUrl: (
      env.OFFICE_EDITOR_WOPI_HOST_URL ?? env.BETTER_AUTH_URL
    ).replace(/\/+$/, ''),
  }
}

export interface WopiTokenClaims {
  fileRecordId: string
  userId: string
  userName: string
  workspaceId: string
  sessionId: string

  canWrite: boolean

  hostRecordId?: string
}

export const WOPI_TOKEN_TTL_SECONDS = 8 * 60 * 60

function wopiSecret(secret: string): string {
  return `wopi-access\u0000${secret}`
}

export async function signWopiToken(
  secret: string,
  claims: WopiTokenClaims,
  ttlSeconds = WOPI_TOKEN_TTL_SECONDS,
): Promise<string> {
  return await new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience('wopi')
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(await hmacKey(wopiSecret(secret), 'sign'))
}

const WOPI_CLAIMS = z.object({
  fileRecordId: z.string(),
  userId: z.string(),
  userName: z.string().nullish(),
  workspaceId: z.string(),
  sessionId: z.string(),
  canWrite: z.boolean().nullish(),
  hostRecordId: z.string().nullish(),
})

export async function verifyWopiToken(
  secret: string,
  token: string,
): Promise<WopiTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(
      token,
      await hmacKey(wopiSecret(secret), 'verify'),
      { audience: 'wopi' },
    )

    const claims = WOPI_CLAIMS.safeParse(payload)

    if (!claims.success) return null

    return {
      fileRecordId: claims.data.fileRecordId,
      userId: claims.data.userId,
      userName: claims.data.userName ?? claims.data.userId,
      workspaceId: claims.data.workspaceId,
      sessionId: claims.data.sessionId,
      canWrite: claims.data.canWrite === true,
      hostRecordId: claims.data.hostRecordId ?? undefined,
    }
  } catch {
    return null
  }
}

export function editorActionUrl(
  discoveryXml: string,
  ext: string,
  action: 'edit' | 'view' = 'edit',
): string | null {
  for (const tag of discoveryXml.matchAll(/<action\b[^>]*>/g)) {
    const attrs = new Map<string, string>()

    for (const m of tag[0].matchAll(/([\w-]+)="([^"]*)"/g)) {
      attrs.set(m[1], m[2])
    }

    if (attrs.get('ext') === ext && attrs.get('name') === action) {
      const url = attrs.get('urlsrc')

      if (url) return url.replace(/&amp;/g, '&')
    }
  }

  return null
}

let discoveryCache: { url: string; xml: string; at: number } | null = null
const DISCOVERY_TTL_MS = 10 * 60 * 1000

export async function fetchDiscovery(
  editorUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const now = Date.now()

  if (
    discoveryCache &&
    discoveryCache.url === editorUrl &&
    now - discoveryCache.at < DISCOVERY_TTL_MS
  ) {
    return discoveryCache.xml
  }

  const res = await fetcher(`${editorUrl}/hosting/discovery`, {
    signal: AbortSignal.timeout(8000),
  })

  if (!res.ok) throw new Error(`editor discovery answered ${res.status}`)
  const xml = await res.text()
  discoveryCache = { url: editorUrl, xml, at: now }

  return xml
}

export function editorFormAction(urlsrc: string, wopiSrc: string): string {
  const sep = urlsrc.includes('?') ? (urlsrc.endsWith('?') ? '' : '&') : '?'

  return `${urlsrc}${sep}WOPISrc=${encodeURIComponent(wopiSrc)}`
}

const LOCK_TTL_MS = 30 * 60 * 1000

export class WopiLocks {
  private held = new Map<string, { lock: string; expires: number }>()

  constructor(private now: () => number = Date.now) {}

  current(fileId: string): string | null {
    const entry = this.held.get(fileId)

    if (!entry) return null

    if (entry.expires <= this.now()) {
      this.held.delete(fileId)

      return null
    }

    return entry.lock
  }

  lock(
    fileId: string,
    lock: string,
  ): { ok: true } | { ok: false; held: string } {
    const current = this.current(fileId)

    if (current !== null && current !== lock)
      return { ok: false, held: current }
    this.held.set(fileId, { lock, expires: this.now() + LOCK_TTL_MS })

    return { ok: true }
  }

  refresh(fileId: string, lock: string) {
    const current = this.current(fileId)

    if (current !== lock) return { ok: false as const, held: current ?? '' }
    this.held.set(fileId, { lock, expires: this.now() + LOCK_TTL_MS })

    return { ok: true as const }
  }

  unlock(fileId: string, lock: string) {
    const current = this.current(fileId)

    if (current !== lock) return { ok: false as const, held: current ?? '' }
    this.held.delete(fileId)

    return { ok: true as const }
  }

  allowsWrite(fileId: string, lock: string | null): boolean {
    const current = this.current(fileId)

    return current === null || current === lock
  }
}

export const wopiLocks = new WopiLocks()
