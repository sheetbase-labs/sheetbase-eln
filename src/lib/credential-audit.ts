import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'

import type * as schema from '#/db/schema'

export type CredentialAuditOperation = 'create' | 'revoke'

export interface CredentialAuditInput {
  actorUserId: string
  workspaceId: string
  credentialId: string
  operation: CredentialAuditOperation
  payload: {
    name?: string
    displayPrefix?: string
    kind?: 'service' | 'personal'
    rotatedFromCredentialId?: string
    rotatedToCredentialId?: string
  }
}

export async function emitCredentialAuditEvent(
  db: NodePgDatabase<typeof schema>,
  input: CredentialAuditInput,
): Promise<void> {
  await db.execute(sql`
    SELECT internal.emit_change_event_as_actor(
      ${input.actorUserId}::text,
      ${input.workspaceId}::uuid,
      'api_credential',
      ${input.credentialId}::uuid,
      ${input.operation}::text,
      NULL::uuid,
      NULL::uuid,
      ${JSON.stringify(input.payload)}::jsonb
    )
  `)
}
