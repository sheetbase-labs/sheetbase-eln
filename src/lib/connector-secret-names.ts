import type { ConnectorSecretEntry } from '#/lib/connector-secret-admin'

/**
 * The names a connector holds after a secret was stored: the write's own
 * answer names the secret, so the list shows it at once. Only the name and
 * time are kept, never the value.
 */
export function withStoredName(
  current: readonly ConnectorSecretEntry[] | undefined,
  secretName: string,
  now: Date = new Date(),
): ConnectorSecretEntry[] {
  const others = (current ?? []).filter(
    (entry) => entry.secretName !== secretName,
  )

  return [...others, { secretName, updatedAt: now.toISOString() }].sort(
    (a, b) => a.secretName.localeCompare(b.secretName),
  )
}
