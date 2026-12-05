import { SignJWT } from 'jose'
import type { JWTPayload } from 'jose'

import { hmacKey } from './hmac-key'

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
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(await hmacKey(secret, 'sign'))
}
