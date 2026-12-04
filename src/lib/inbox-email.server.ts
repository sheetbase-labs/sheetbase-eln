import type { Client } from 'pg'
import { logger } from './logger'

export interface InboxEmailQuery {
  query: Client['query']
}

interface Subscriber {
  user_id: string
  workspace_id: string | null
  event_type: string
  inbox_kinds: string[]
  primed: boolean
  email: boolean
  digest: boolean
}

interface WaitingItem {
  kind: string
  title: string
  reason: string | null
  item_key: string
}

const WAITING_ITEMS = `
  SELECT i.kind, i.title, i.reason,
         i.kind || ':' || COALESCE(i.source_id::text, i.record_id::text, i.identifier, i.title, 'Untitled')
           || COALESCE('@' || extract(epoch FROM i.created_at)::text, '') AS item_key
    FROM internal.my_work_items_all i
   WHERE i.kind = ANY($1::text[])
     AND i.state IS DISTINCT FROM 'following'
     AND (i.kind <> 'agent_proposal' OR EXISTS (
           SELECT 1 FROM api.agent_operation_proposals ap
            WHERE ap.id = i.source_id
              AND (ap.approver_user_id IS NULL
                   OR ap.approver_user_id::text = api.current_user_id()::text)))`

export async function sweepInboxEmails(
  client: InboxEmailQuery,
  appUrl: string,
  options: { email?: boolean } = {},
): Promise<{ queued: number; digested: number }> {
  const sendEmail = options.email ?? true

  const subscribers = await client.query<Subscriber>(
    'SELECT * FROM internal.inbox_email_subscribers()',
  )

  let queued = 0
  let digested = 0

  for (const subscriber of subscribers.rows) {
    if (!subscriber.workspace_id) continue
    let items: WaitingItem[]

    try {
      items = await readWaitingItems(client, subscriber)
    } catch (error) {
      logger.warn('inbox email: could not read an Inbox', {
        error: error instanceof Error ? error.message : String(error),
      })
      continue
    }

    for (const item of items) {
      if (subscriber.email && sendEmail) {
        const sent = await client.query<{ queued: boolean }>(
          'SELECT internal.queue_inbox_email($1, $2, $3, $4, $5, $6, $7) AS queued',
          [
            subscriber.user_id,
            subscriber.workspace_id,
            subscriber.event_type,
            item.item_key,
            item.title,
            [item.title, item.reason, `Open your Inbox: ${appUrl}/inbox`]
              .filter(Boolean)
              .join('\n'),
            !subscriber.primed,
          ],
        )

        if (sent.rows[0]?.queued) queued += 1
      }

      if (subscriber.digest && subscriber.primed) {
        await client.query(
          'SELECT internal.record_inbox_digest_item($1, $2, $3, $4, $5)',
          [
            subscriber.user_id,
            subscriber.workspace_id,
            subscriber.event_type,
            item.item_key,
            item.title,
          ],
        )
        digested += 1
      }
    }

    if (!subscriber.primed) {
      await client.query('SELECT internal.mark_inbox_email_primed($1, $2)', [
        subscriber.user_id,
        subscriber.event_type,
      ])
    }
  }

  return { queued, digested }
}

async function readWaitingItems(
  client: InboxEmailQuery,
  subscriber: Subscriber,
): Promise<WaitingItem[]> {
  await client.query('BEGIN')

  try {
    await client.query('SET LOCAL ROLE authenticated')
    await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({
        sub: subscriber.user_id,
        workspace_id: subscriber.workspace_id,
        role: 'authenticated',
      }),
    ])

    const result = await client.query<WaitingItem>(WAITING_ITEMS, [
      subscriber.inbox_kinds,
    ])

    return result.rows
  } finally {
    await client.query('ROLLBACK')
  }
}
