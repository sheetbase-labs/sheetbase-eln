# Open tables

## What it is for

Open tables write the workspace's data as Parquet files with open table
metadata, on the file store the install already uses. An analyst opens them in
DuckDB, Polars or Spark and joins them with other data, without a Sheetbase
export and without asking for database access.

What is written: every model view (including measurement tables), and every
dataset version as its own snapshot, so a query can ask for the data as it was
at a version.

## Setting it up

Settings > Open data > Open tables (needs integrations access and data access).

1. Switch **Write open tables** on. The tables hold what **you** can see (see
   below), so you need data access.
2. Wait for the first pass; the status table fills in. Passes run in the
   background, a few minutes after data changes, never during a request.
3. Create a **table login** and copy its password. The settings page shows the
   DuckDB, Polars and Spark snippets with your connection details filled in.

Needs `SHEETBASE_SQL_HOST` (and port/database if they differ from the
defaults), the same setting SQL logins use, so the analyst's machine can reach
the catalogue. Files are served by the app itself at `/api/lake/files/…`, so
nothing is Railway-only: with S3 or MinIO configured as the file store the
Parquet files live there, otherwise in Postgres like other files.

## Archived records

Archiving a record is not deleting it, so archived records stay in the model
tables and older analyses that refer to them keep working. Every model table
has an `archived_at` column: empty for a current record, the time it was
archived otherwise. To read current records only, filter on it:

```sql
SELECT * FROM lab.main.samples WHERE archived_at IS NULL;
```

Archiving or restoring a record changes only that table, at the next pass
(or at once with "Refresh now"). The column carries its description into
Iceberg, DuckLake and Phlo as a column comment. Instruments cannot be
archived, so theirs is always empty. When Sheetbase adds a column to a table
(as `archived_at` was added), the Phlo loader adds it to Phlo's table too.

## What the tables are called

A model view keeps its model's name (`samples`, `experiments`). A dataset is
named after what it is, not its number: "ELISA capsid titre and turbidity"
becomes `elisa_capsid_titre_and_turbidity`. Two tables are written for it:

- `<name>` holds the **saved versions**. Each snapshot is one version a person
  saved. The commit message names the version, the author is the person (or API
  key) that saved it, and the commit information carries when. Read an earlier
  version with `AT (VERSION => <snapshot id>)`; `lab.snapshots()` lists them.
- `<name>_live` is the **live working copy**, as of the dataset's latest
  change. It includes edits nobody has saved as a version yet, so it can differ
  from every saved version. Its table comment says so. A dataset nobody has
  saved yet has only the live table.

When a dataset is renamed, its table is renamed with it. The old name stays
readable as a view (so queries and logins that use it keep working) and pipeline
steps that name the old table still find it. The files do not move.

A link to a record (such as a sample) keeps its id and gets two columns beside
it, `<column>_display_id` (the number people use, like `SMP-2249`) and
`<column>_title`. Each column and table carries a comment with the lab's name
for it, its unit and its description, so `DESCRIBE` and the Iceberg schema
explain themselves.

## Two formats, one set of files

The Parquet files are the same for both formats.

**DuckLake** keeps its catalogue in plain Postgres tables, which an install
already has. DuckDB reads it natively; Polars and Spark read the Parquet files.

**Iceberg** metadata is written beside each table (manifests and a metadata
file per change), and a read-only **Iceberg REST catalogue** serves it:

- Catalogue: `https://<app>/api/lake/iceberg/<workspace id>` (namespace `main`,
  one table per open table; renamed tables answer to their old names).
- Metadata and data files: `https://<app>/api/lake/files/<workspace id>/...`.
- Both use the table login's password as a bearer token. Nothing can be written
  through the catalogue.
- Every Iceberg snapshot carries `sheetbase.author` and `sheetbase.message`
  in its summary; column comments are the schema's `doc`.

PyIceberg, DuckDB's Iceberg extension and anything else that can fetch files
over HTTPS with a header read it. The settings page shows a PyIceberg snippet.
Engines that only read `s3://` or `hdfs://` locations (Trino, Spark's Iceberg
runtime) cannot open the https file addresses; load the tables with PyIceberg
or DuckDB (for example through a dlt source) and write them where those
engines look.

### Loading into Phlo or any dlt destination

`sdks/phlo` is a dlt source and Phlo source connector (`phlo-sheetbase`) that
reads the Iceberg catalogue and loads it where Trino and Spark can read it. It
keeps the readable names, units, descriptions and the person who saved each
version, loads only tables whose snapshot changed, and adds `sheetbase_columns`
and `sheetbase_tables` so the meaning lands beside the data. Each Iceberg table
carries `sheetbase.kind` (`model_view`, `dataset` or `dataset_live`) and
`sheetbase.primary-key` so a loader knows how to treat it. The Settings > Open
data connection snippets include it. See `sdks/phlo/README.md`. `load_into_phlo` writes into Phlo's own Iceberg tables
(deletions follow, column comments carry units and descriptions) so Trino reads
them. It also works on Phlo's Docker-free puddle stack (DuckLake), where units and
descriptions become column comments.

Iceberg history covers the table as it is now: when a dataset's columns change,
the table starts a new history, as in DuckLake.

## Who sees what

Open tables are a data steward feature. They are off until someone with data
access (the Data steward role by default, configurable under Settings, plus
owners and admins) switches them on, and only people with data access can make
logins, see the connection snippets or read the tables through the API.

Parquet files carry no row-level security, so there is one set of files per
workspace, not one per member. The export runs as the person who turned open
tables on, through the reporting views and the row-level rules that person is
subject to, and a table login reads all of it. A login stops working when its
owner loses data access or is suspended: the app refuses its file requests at
once, and the background pass revokes the login and its database role within a
minute. A person who needs a narrower view should use a SQL login on the
reporting views instead, which keeps each person's own row rules.

Logins read the catalogue through a read-only database user, and the files
through a bearer token. Revoking a login stops both immediately.

## Limits

A table is capped at 2,000,000 rows per pass. Dataset versions are written 25
per pass, newest first, so a large backlog fills over several passes.
