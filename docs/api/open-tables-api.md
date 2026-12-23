# Open tables API

Open tables write a workspace's model views, measurement tables and dataset
versions as Parquet files on the workspace's own file store, with DuckLake
catalogue tables beside them. Analysts then read the data in DuckDB, Polars or
Spark without going through Sheetbase. For what it means and how to set it up,
see [`../operations/open-tables.md`](../operations/open-tables.md).

## Reading

`GET /api/db/lake_tables` (scope `datasets:read`; only people with data access
see rows). One row per table: `table_name`, `aliases` (names it had before a
rename; they still work), `source_kind` (`model_view`, `dataset` for the saved
versions of a dataset, or `dataset_live` for its live working copy), `status`
(`pending`, `ready`, `failed`), `row_count`, `byte_size`, `file_count`,
`columns` (with the lab's label, unit and description), `snapshots` (the
snapshots a time-travel query can use), `iceberg_metadata` (the current Iceberg
metadata file), `last_snapshot_at` and `last_error`.

Each saved dataset version is its own snapshot of `<dataset name>`, with the
person who saved it as the snapshot's author, so a query at that snapshot
matches what the app shows for that version. `<dataset name>_live` holds the
current rows, saved or not.

## Calls

| Call                                      | Scope         | What it does                                                        |
| ----------------------------------------- | ------------- | ------------------------------------------------------------------- |
| `POST /api/db/rpc/lake_settings`          | `admin:read`  | Whether open tables are on, and how the last pass went              |
| `POST /api/db/rpc/set_lake_settings`      | `admin:write` | Turn them on or off. The tables follow the person who turns them on |
| `POST /api/db/rpc/request_lake_refresh`   | `admin:write` | Ask for a pass now                                                  |
| `POST /api/db/rpc/list_lake_credentials`  | `admin:read`  | The logins that can read the tables (never their passwords)         |
| `POST /api/db/rpc/revoke_lake_credential` | `admin:write` | Stop a login straight away                                          |

Making a login hands out a password that is shown once, so it is done at
Settings > Open data. Turning tables on needs a personal token and the
caller's own data access.

## Reading the tables

A login is a read-only database user that can see the catalogue and nothing
else, plus a bearer token for the file endpoint
`/api/lake/files/<workspace id>/main/<table>/<file>.parquet` (HTTP range
requests are supported). The settings page shows ready-made DuckDB, Polars
and Spark snippets; the DuckDB form is:

```sql
INSTALL ducklake; INSTALL postgres; INSTALL httpfs;
CREATE SECRET lab_files (TYPE http, BEARER_TOKEN '<login password>');
ATTACH 'ducklake:postgres:dbname=<db> host=<host> port=<port> user=<login> password=<login password>' AS lab (
  DATA_PATH 'https://<app>/api/lake/files/<workspace id>/',
  OVERRIDE_DATA_PATH true,
  METADATA_SCHEMA 'lake_<workspace id without dashes>',
  READ_ONLY
);
SELECT * FROM lab.main.<table> LIMIT 10;
```

## Iceberg

The same tables are served as Iceberg through a read-only REST catalogue at
`/api/lake/iceberg/<workspace id>` (`GET /v1/config`, `/v1/namespaces`,
`/v1/namespaces/main/tables`, `/v1/namespaces/main/tables/<table>`), using the
same login password as a bearer token. Metadata files are served from
`/api/lake/files/<workspace id>/iceberg/<table folder>/metadata/`. Any write
call answers `405`. See [`../operations/open-tables.md`](../operations/open-tables.md)
for the reader snippets and what Trino-style engines need.

Each Iceberg table also has properties `sheetbase.kind` (`model_view`, `dataset`
for saved versions, `dataset_live`) and `sheetbase.primary-key` (`id` or
`row_id`). The `phlo-sheetbase` source in `sdks/phlo` uses them to load the
tables into Phlo or any dlt destination.

## Who sees what

Row-level security does not follow a Parquet file. Instead the tables are
written **as the person who turned them on**, through the same views and
row-level rules that person is subject to, and a login can read the result.
So the tables hold what that person can see, and anyone with a login reads all
of it. Logins therefore need data access and stop working when their owner
loses it. A lab that wants per-person filtering keeps using SQL logins on the
reporting views (see [`../operations/data-access.md`](../operations/data-access.md)).

## Events

`lake.table.updated` and `lake.settings.updated`; see
[`event-catalogue.md`](event-catalogue.md).

## Archived records

Model tables keep archived records. The `archived_at` column is empty for a
current record and holds the archive time otherwise; filter
`archived_at IS NULL` for current records only.
