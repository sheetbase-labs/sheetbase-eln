import { createHash } from 'node:crypto'

import { sql } from 'drizzle-orm'

import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

/** Keeps a seeded file's bytes in the database, where the live demo reads them. */
export async function storeSeedBytes(
  db: Db,
  key: string,
  bytes: Buffer,
): Promise<{ checksum: string }> {
  const checksum = createHash('sha256').update(bytes).digest('hex')
  await db.execute(sql`
    INSERT INTO internal.file_blobs (storage_key, byte_size, checksum)
    VALUES (${key}, ${bytes.length}, ${checksum}) ON CONFLICT (storage_key) DO NOTHING`)
  await db.execute(sql`
    INSERT INTO internal.file_blob_chunks (storage_key, seq, data)
    VALUES (${key}, 0, ${bytes}) ON CONFLICT DO NOTHING`)

  return { checksum }
}
