import type { Client } from 'pg'

export const JOB_QUEUE_SCHEMA: 'pgboss'

export function applyJobQueueSchema(
  client: Pick<Client, 'query'>,
  options?: { appRole?: string | null },
): Promise<number | null>

export function roleFromConnectionString(
  connectionString: string | undefined,
): string | null
