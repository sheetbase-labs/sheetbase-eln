import type { InboxCounts } from './predicate'

export interface InboxCountConnection {
  query: <T>(sql: string, values?: unknown[]) => Promise<{ rows: T[] }>
  release: () => void
}

export interface InboxCountPool {
  connect: () => Promise<InboxCountConnection>
}

export async function getInboxCounts(
  workspaceId: string,
  userId: string,

  pool?: InboxCountPool,
): Promise<InboxCounts | null> {
  const client: InboxCountPool =
    pool ?? (await import('#/db/client.server')).db.$client

  const connection = await client.connect()

  try {
    await connection.query('begin')
    await connection.query('set local role authenticated')
    await connection.query(
      "select set_config('request.jwt.claims', $1, true)",
      [
        JSON.stringify({
          sub: userId,
          workspace_id: workspaceId,
          role: 'authenticated',
        }),
      ],
    )

    const { rows } = await connection.query<InboxCounts>(
      'select total, reviews from api.inbox_needs_action_counts()',
    )

    await connection.query('commit')

    const [counts] = rows

    return { total: counts.total, reviews: counts.reviews }
  } catch {
    await connection.query('rollback').catch(() => {})

    return null
  } finally {
    connection.release()
  }
}
