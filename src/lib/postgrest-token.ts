import { SignJWT } from 'jose'
import type { JWTPayload } from 'jose'

import { hmacKey } from './hmac-key'

export const ISSUED_AT_SKEW_SECONDS = 10

export interface PostgrestClaimsInput {
  userId: string
  workspaceId: string
  sessionId: string

  clientId?: string | null

  ttlSeconds?: number
}

export async function mintPostgrestToken(
  secret: string,
  input: PostgrestClaimsInput,
): Promise<string> {
  const ttl = input.ttlSeconds ?? 120

  // PostgREST refuses a token issued in its future ("JWT issued at future",
  // a 401 on a signed-in page). Its clock and this one can differ by a moment,
  // on one machine after a clock step and between machines all the time, so
  // the token says it was issued a little before now.
  const issuedAt = Math.floor(Date.now() / 1000) - ISSUED_AT_SKEW_SECONDS

  const claims: JWTPayload = {
    sub: input.userId,
    workspace_id: input.workspaceId,
    session_id: input.sessionId,
    role: 'authenticated',
  }

  if (input.clientId) {
    claims.client_id = input.clientId
  }

  return await new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(issuedAt)
    .setExpirationTime(`${ttl}s`)
    .sign(await hmacKey(secret, 'sign'))
}
