import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '#/db/client.server'
import { connectorSecrets } from '#/db/schema'
import { openSecret, secretKey } from '#/lib/connector-secrets.server'
import { ConnectorExecutionError } from './execution.server'

export async function loadConnectorSecrets(input: {
  workspaceId: string
  connectorId: string

  required: readonly string[]

  optional?: readonly string[]
}): Promise<Record<string, string>> {
  const rows = await db
    .select({
      secretName: connectorSecrets.secretName,
      ciphertext: connectorSecrets.ciphertext,
    })
    .from(connectorSecrets)
    .where(
      and(
        eq(connectorSecrets.workspaceId, input.workspaceId),
        eq(connectorSecrets.connectorId, input.connectorId),
      ),
    )

  const values: Record<string, string> = {}

  for (const row of rows) {
    values[row.secretName] = openSecret(
      Buffer.from(row.ciphertext).toString('utf8'),
      secretKey(),
    )
  }

  const missing = input.required.filter((name) => !values[name])

  if (missing.length > 0) {
    throw new ConnectorExecutionError(
      'secret_missing',
      `This connector is missing required credentials: ${missing.join(', ')}. A steward must set them.`,
    )
  }

  const allowed = new Set([...input.required, ...(input.optional ?? [])])

  for (const name of Object.keys(values)) {
    if (!allowed.has(name)) delete values[name]
  }

  return values
}

export function redactSecrets(
  payload: Record<string, z.core.util.JSONType>,
  secrets: Record<string, string>,
): Record<string, z.core.util.JSONType> {
  const secretValues = Object.values(secrets).filter((v) => v.length >= 4)

  const redact = (value: z.core.util.JSONType): z.core.util.JSONType => {
    const text = z.string().safeParse(value)

    if (text.success) {
      return secretValues.reduce(
        (redacted, secret) => redacted.split(secret).join('[redacted]'),
        text.data,
      )
    }

    if (Array.isArray(value)) return value.map(redact)

    if (value instanceof Object && !Array.isArray(value)) {
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [key, redact(inner)]),
      )
    }

    return value
  }

  return Object.fromEntries(
    Object.entries(payload).map(([key, value]) => [key, redact(value)]),
  )
}
