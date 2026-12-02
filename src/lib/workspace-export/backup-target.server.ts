/**
 * The off-site backup target, chosen in Settings → Backups instead of in the
 * server's environment. A workspace points its backups at a bucket on any
 * S3-compatible service; the secret key is sealed with the same key as
 * connector secrets, never returned, and never written to a log.
 *
 * The environment (`SHEETBASE_BACKUP_S3_*`) still works as the host-wide
 * default. A target set here wins for its workspace.
 */
import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import { z } from 'zod'

import {
  openSecret,
  sealSecret,
  secretKey,
} from '#/lib/connector-secrets.server'
import { S3ObjectStorage } from '#/lib/file-storage/s3'
import type { ObjectStorage } from '#/lib/file-storage/types'

export const backupTargetInput = z.strictObject({
  bucket: z
    .string()
    .trim()
    .min(3)
    .max(255)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, 'A bucket name has no spaces.'),
  endpoint: z
    .string()
    .trim()
    .url()
    .refine((value) => /^https?:\/\//.test(value), 'Use an http or https URL.')
    .nullish(),
  region: z.string().trim().min(1).max(64).default('us-east-1'),
  accessKeyId: z.string().trim().min(1).max(256),
  /** Left out to keep the stored key when only other fields change. */
  secretAccessKey: z.string().min(1).max(512).optional(),
  prefix: z
    .string()
    .trim()
    .max(200)
    .regex(/^[a-zA-Z0-9/_.-]*$/, 'A folder has no spaces or symbols.')
    .default(''),
  pathStyle: z.boolean().default(true),
})

export type BackupTargetInput = z.infer<typeof backupTargetInput>

/** What the page may see: everything but the secret. */
export interface BackupTargetView {
  bucket: string
  endpoint: string | null
  region: string
  accessKeyId: string
  prefix: string
  pathStyle: boolean
  hasSecret: true
  lastTestedAt: string | null
  lastTestError: string | null
}

interface TargetRow {
  bucket: string
  endpoint: string | null
  region: string
  access_key_id: string
  secret_sealed: string
  prefix: string
  path_style: boolean
  last_tested_at: string | null
  last_test_error: string | null
}

const COLUMNS = `bucket, endpoint, region, access_key_id, secret_sealed, prefix,
  path_style, last_tested_at::text, last_test_error`

async function readRow(
  pool: Pick<Pool, 'query'>,
  workspaceId: string,
): Promise<TargetRow | null> {
  const { rows } = await pool.query<TargetRow>(
    `SELECT ${COLUMNS} FROM internal.workspace_backup_targets WHERE workspace_id = $1::uuid`,
    [workspaceId],
  )

  return rows.at(0) ?? null
}

export async function readBackupTarget(
  pool: Pick<Pool, 'query'>,
  workspaceId: string,
): Promise<BackupTargetView | null> {
  const row = await readRow(pool, workspaceId)

  return row
    ? {
        bucket: row.bucket,
        endpoint: row.endpoint,
        region: row.region,
        accessKeyId: row.access_key_id,
        prefix: row.prefix,
        pathStyle: row.path_style,
        hasSecret: true,
        lastTestedAt: row.last_tested_at,
        lastTestError: row.last_test_error,
      }
    : null
}

/** The storage for a workspace's own target, or null when it has none. */
export async function backupTargetStorage(
  pool: Pick<Pool, 'query'>,
  workspaceId: string,
): Promise<ObjectStorage | null> {
  const row = await readRow(pool, workspaceId)

  return row ? storageFor(row) : null
}

function storageFor(row: TargetRow): ObjectStorage {
  return new S3ObjectStorage({
    bucket: row.bucket,
    endpoint: row.endpoint ?? undefined,
    region: row.region,
    accessKeyId: row.access_key_id,
    secretAccessKey: openSecret(row.secret_sealed, secretKey()),
    pathStyle: row.path_style,
    prefix: row.prefix,
  })
}

export async function saveBackupTarget(
  pool: Pick<Pool, 'query'>,
  workspaceId: string,
  input: BackupTargetInput,
  userId: string,
): Promise<void> {
  let sealed: string

  if (input.secretAccessKey) {
    sealed = sealSecret(input.secretAccessKey, secretKey())
  } else {
    const existing = await readRow(pool, workspaceId)

    if (!existing) throw new Error('A secret access key is needed.')
    sealed = existing.secret_sealed
  }

  // Changing where copies go makes the earlier test meaningless.
  await pool.query(
    `INSERT INTO internal.workspace_backup_targets
       (workspace_id, bucket, endpoint, region, access_key_id, secret_sealed,
        prefix, path_style, updated_by_user_id)
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (workspace_id) DO UPDATE
       SET bucket = EXCLUDED.bucket, endpoint = EXCLUDED.endpoint,
           region = EXCLUDED.region, access_key_id = EXCLUDED.access_key_id,
           secret_sealed = EXCLUDED.secret_sealed, prefix = EXCLUDED.prefix,
           path_style = EXCLUDED.path_style, last_tested_at = NULL,
           last_test_error = NULL, updated_at = now(),
           updated_by_user_id = EXCLUDED.updated_by_user_id`,
    [
      workspaceId,
      input.bucket,
      input.endpoint ?? null,
      input.region,
      input.accessKeyId,
      sealed,
      input.prefix,
      input.pathStyle,
      userId,
    ],
  )
}

export async function removeBackupTarget(
  pool: Pick<Pool, 'query'>,
  workspaceId: string,
): Promise<void> {
  await pool.query(
    'DELETE FROM internal.workspace_backup_targets WHERE workspace_id = $1::uuid',
    [workspaceId],
  )
}

export type TargetTestResult = { ok: true } | { ok: false; error: string }

/** A reason a person can read: never the secret, a URL with credentials or a stack. */
export function describeTargetError(error: Error, status?: number): string {
  const { message, name } = error
  const code = status ? ` ${status}` : ''

  if (/AccessDenied|Forbidden|403/.test(name + message + code))
    return 'The bucket refused these keys. Give them permission to write, read and delete in this bucket.'

  if (
    /InvalidAccessKeyId|SignatureDoesNotMatch|401/.test(name + message + code)
  )
    return 'The access key or secret is not right.'

  if (/NoSuchBucket/.test(name + message + code))
    return 'That bucket does not exist on this service.'

  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed/.test(message))
    return 'Could not reach the service. Check the endpoint address.'

  return message.replace(/\s+/g, ' ').slice(0, 200)
}

/**
 * Proves the target works the way a backup will use it: writes a small object,
 * reads it back byte for byte and deletes it. Records the outcome.
 */
export async function testBackupTarget(
  pool: Pick<Pool, 'query'>,
  workspaceId: string,
  storage?: ObjectStorage | null,
): Promise<TargetTestResult> {
  const target = storage ?? (await backupTargetStorage(pool, workspaceId))

  if (!target) return { ok: false, error: 'No off-site target is set.' }

  const key = `backups/${workspaceId}/.connection-test-${randomUUID().slice(0, 8)}`
  const payload = new TextEncoder().encode(`sheetbase backup check ${key}`)
  let result: TargetTestResult = { ok: true }

  try {
    await target.putStream(
      key,
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(payload)
          controller.close()
        },
      }),
      1024,
    )

    const opened = await target.getStream(key)
    const read = await new Response(opened.stream).arrayBuffer()

    if (new TextDecoder().decode(read) !== new TextDecoder().decode(payload)) {
      throw new Error('What was read back did not match what was written.')
    }
  } catch (error) {
    result = {
      ok: false,
      error: describeTargetError(
        error instanceof Error ? error : new Error(String(error)),
      ),
    }
  } finally {
    await target.delete(key).catch(() => undefined)
  }

  await pool.query(
    `UPDATE internal.workspace_backup_targets
        SET last_tested_at = now(), last_test_error = $2
      WHERE workspace_id = $1::uuid`,
    [workspaceId, result.ok ? null : result.error],
  )

  return result
}
