import type { ExecConnection } from './pipeline-execute.server'
import type { PipelineConfig } from './pipelines/config'
import { pipelineNotifySteps } from './pipelines/config'
import {
  PipelineEndStepError,
  resolvePipelineActionValue,
} from './pipeline-actions.server'
import { openSecret } from './connector-secrets.server'
import { deriveWebhookSecretKey, signPayload } from './webhook-signing'
import type {
  PipelineRunNotification,
  PipelineRunNotificationResult,
} from './notification-channels'
import { channelBody, emailMessage } from './notification-channels'
import type { PythonInputRow } from './pipeline-python.server'

export interface PipelineNotificationContext {
  parameters: PythonInputRow
  previous: PythonInputRow[]
  output: PythonInputRow

  outputs?: PythonInputRow[]
  actions: PythonInputRow

  previousFor?: Record<string, PythonInputRow[]>
}

interface PipelineNotificationRunResult extends PipelineRunNotificationResult {
  notificationDeliveryIds?: string[]
}

export async function queuePipelineNotifications(
  conn: ExecConnection,
  run: { id: string; workspace_id: string; definition_version_id: string },
  config: PipelineConfig,
  result: PipelineNotificationRunResult,
  context: PipelineNotificationContext,
): Promise<void> {
  const targets = pipelineNotifySteps(config)

  if (!targets.length) return
  await conn.query('SET ROLE NONE')

  const { rows: events } = await conn.query<{ id: string; created_at: string }>(
    `SELECT id, created_at::text FROM api.change_events
     WHERE workspace_id = $1 AND entity_type = 'pipeline_run' AND entity_uuid = $2 AND operation = 'create'
     ORDER BY sequence LIMIT 1`,
    [run.workspace_id, run.id],
  )

  const event = events.at(0)

  if (!event)
    throw new Error('The run event could not be found; no webhook was queued.')
  const deliveryIds: string[] = []

  const send = async (target: (typeof targets)[number]) => {
    const { rows } = await conn.query<{
      ciphertext: Buffer | null
      channel_type: string
      recipient_user_id: string | null
    }>(
      `SELECT sec.ciphertext, sub.channel_type, sub.recipient_user_id
         FROM api.webhook_subscriptions sub
         LEFT JOIN internal.webhook_secrets sec
           ON sec.subscription_id = sub.id AND sec.secret_name = 'signing_secret'
        WHERE sub.id = $1 AND sub.workspace_id = $2 AND sub.status = 'active'`,
      [target.subscriptionId, run.workspace_id],
    )

    const channel = rows.at(0)

    if (!channel)
      throw new Error(
        'A webhook destination is unavailable. Choose an active destination and retry.',
      )

    const payload: PipelineRunNotification = {
      schemaVersion: '1',
      eventType: 'pipeline.run.completed',
      eventId: event.id,
      workspaceId: run.workspace_id,
      runId: run.id,
      definitionVersionId: run.definition_version_id,
      result: {
        rowCount: result.rowCount,
        outputDatasetId: result.outputDatasetId,
        outputDatasetVersionId: result.outputDatasetVersionId,
        outputLabel: result.outputLabel,
      },
    }

    if (target.payload) {
      payload.data = resolvePipelineActionValue(target.payload, {
        parameters: context.parameters,
        previous: context.previousFor?.[target.name] ?? context.previous,
        output: context.output,
        outputs: context.outputs,
        actions: context.actions,
      })
    }

    const body = channelBody(rows[0]?.channel_type, payload)

    if (channel.channel_type === 'email') {
      const recipient = await conn.query<{ email: string }>(
        `SELECT email FROM internal."user" WHERE id = $1`,
        [channel.recipient_user_id],
      )

      const address = recipient.rows[0]?.email

      if (!address)
        throw new Error(
          'An email destination has no reachable address. Choose an active destination and retry.',
        )
      const message = emailMessage(payload)
      await conn.query(
        `INSERT INTO internal.email_deliveries(
           workspace_id, user_id, to_email, event_type, subject, body
         ) VALUES ($1, $2, $3, 'pipeline.run.completed', $4, $5)`,
        [
          run.workspace_id,
          channel.recipient_user_id,
          address,
          message.subject,
          message.body,
        ],
      )

      return
    }

    const stored = channel.ciphertext?.toString('utf8')

    if (!stored)
      throw new Error(
        'A webhook destination is unavailable. Choose an active destination and retry.',
      )
    const master = process.env.BETTER_AUTH_SECRET

    if (!master) throw new Error('Webhook signing is not configured.')

    const secret = stored.startsWith('v1.')
      ? openSecret(stored, deriveWebhookSecretKey(master))
      : stored

    if (Buffer.byteLength(body) > 64 * 1024)
      throw new Error(
        'Webhook payload exceeds 64 KiB. Choose fewer values to send.',
      )
    const signature = signPayload(body, secret)

    const inserted = await conn.query<{ id: string }>(
      `INSERT INTO api.webhook_deliveries
       (workspace_id, subscription_id, change_event_id, event_type, payload, body, signature, attempt, status, next_attempt_at)
       VALUES ($1, $2, $3, 'pipeline.run.completed', $4::jsonb, $5, $6, 0, 'pending', now())
       ON CONFLICT (subscription_id, change_event_id) WHERE replay_of_delivery_id IS NULL DO NOTHING RETURNING id`,
      [
        run.workspace_id,
        target.subscriptionId,
        event.id,
        JSON.stringify(payload),
        body,
        signature,
      ],
    )

    if (inserted.rows[0]) deliveryIds.push(inserted.rows[0].id)
  }

  for (const target of targets) {
    try {
      await send(target)
    } catch (error) {
      throw new PipelineEndStepError(
        target.name,
        `Notification ${target.name}`,
        error instanceof Error ? error : new Error(String(error)),
      )
    }
  }

  result.notificationDeliveryIds = deliveryIds
}
