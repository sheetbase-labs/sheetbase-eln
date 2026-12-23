import type { QueryResultRow } from 'pg'

import type { ObjectStorage } from '../file-storage/types'
import { buildIceberg } from './iceberg'
import type { IcebergFile, IcebergSnapshotInfo } from './iceberg'
import type { LakeColumn, LakeType } from './lake-parquet'

interface Queryable {
  query: <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: T[] }>
}

const ident = (name: string): string => {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(name)) {
    throw new Error(`unsafe lake identifier: ${name}`)
  }

  return `"${name}"`
}

export const icebergKey = (
  workspaceId: string,
  dir: string,
  file: string,
): string => `lake/${workspaceId}/iceberg/${dir}/metadata/${file}`

export function filesBase(baseUrl: string, workspaceId: string): string {
  return `${baseUrl.replace(/\/$/, '')}/api/lake/files/${workspaceId}`
}

// Writes the Iceberg metadata for one table beside its DuckLake files and
// returns the address of the current metadata file (the one a catalogue hands
// out). Files already written are left alone: their names are fixed by the
// snapshot they describe.
export async function writeIcebergMetadata(
  conn: Queryable,
  storage: ObjectStorage,
  input: {
    baseUrl: string
    workspaceId: string
    schema: string
    tableId: number
    dir: string
    comment: string | null
    columnDocs: Array<string | null>
    properties?: Record<string, string>
  },
): Promise<string> {
  const s = ident(input.schema)
  const { workspaceId, dir } = input

  const table = (
    await conn.query<{ table_uuid: string }>(
      `SELECT table_uuid::text AS table_uuid FROM ${s}.ducklake_table
        WHERE table_id = $1 AND end_snapshot IS NULL`,
      [input.tableId],
    )
  ).rows.at(0)

  if (!table) throw new Error('the table is not in the lake catalogue')

  const columns = (
    await conn.query<{ column_name: string; column_type: string }>(
      `SELECT column_name, column_type FROM ${s}.ducklake_column
        WHERE table_id = $1 AND end_snapshot IS NULL ORDER BY column_order`,
      [input.tableId],
    )
  ).rows.map((c): LakeColumn => ({
    name: c.column_name,
    // SAFETY: the catalogue only holds types this app wrote.
    type: c.column_type as LakeType,
  }))

  const base = filesBase(input.baseUrl, workspaceId)

  const files = (
    await conn.query<{
      path: string
      record_count: string
      file_size_bytes: string
      begin_snapshot: string
      end_snapshot: string | null
    }>(
      `SELECT path, record_count, file_size_bytes, begin_snapshot, end_snapshot
         FROM ${s}.ducklake_data_file WHERE table_id = $1
        ORDER BY begin_snapshot, file_order`,
      [input.tableId],
    )
  ).rows.map((f): IcebergFile => ({
    url: `${base}/main/${dir}/${f.path}`,
    recordCount: Number(f.record_count),
    sizeBytes: Number(f.file_size_bytes),
    beginSnapshot: Number(f.begin_snapshot),
    endSnapshot: f.end_snapshot === null ? null : Number(f.end_snapshot),
  }))

  const ids = [
    ...new Set(
      files.flatMap((f) =>
        f.endSnapshot === null
          ? [f.beginSnapshot]
          : [f.beginSnapshot, f.endSnapshot],
      ),
    ),
  ]

  const snapshots = new Map<number, IcebergSnapshotInfo>()

  if (ids.length > 0) {
    const found = (
      await conn.query<{
        snapshot_id: string
        snapshot_time: Date
        author: string | null
        commit_message: string | null
        commit_extra_info: string | null
      }>(
        `SELECT s.snapshot_id, s.snapshot_time, c.author, c.commit_message, c.commit_extra_info
           FROM ${s}.ducklake_snapshot s
           LEFT JOIN ${s}.ducklake_snapshot_changes c USING (snapshot_id)
          WHERE s.snapshot_id = ANY($1::bigint[])`,
        [ids],
      )
    ).rows

    for (const r of found) {
      snapshots.set(Number(r.snapshot_id), {
        time: new Date(r.snapshot_time),
        author: r.author,
        message: r.commit_message,
        info: r.commit_extra_info,
      })
    }
  }

  const location = `${base}/iceberg/${dir}`

  const built = buildIceberg({
    tableUuid: table.table_uuid,
    tableId: input.tableId,
    metadataUrl: `${location}/metadata`,
    location,
    columns,
    columnDocs: input.columnDocs,
    comment: input.comment,
    properties: input.properties,
    files,
    snapshots,
  })

  await Promise.all(
    built.files.map(async (file) => {
      const key = icebergKey(workspaceId, dir, file.name)

      if (await storage.head(key)) return
      await storage.putStream(
        key,
        new Blob([new Uint8Array(file.bytes)]).stream(),
        256 * 1024 * 1024,
      )
    }),
  )

  return built.metadataName
}
