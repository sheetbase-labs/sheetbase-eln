# phlo-sheetbase

A Sheetbase source for [Phlo](https://pypi.org/project/phlo/) and
[dlt](https://dlthub.com). It loads a lab's **open tables** (the Parquet and
Iceberg tables Sheetbase writes when a data steward switches them on) into any
dlt destination, and keeps what the lab said about the data: readable table
names, each column's unit (with its UCUM code) and description, and who saved
each version of a dataset.

Not on PyPI yet. Install it from the Sheetbase repository:

```bash
pip install "phlo-sheetbase @ git+https://github.com/sheetbase-labs/sheetbase-eln#subdirectory=sdks/phlo"
```

## You need

- Open tables switched on in Settings > Open data, and a **table login** there.
  The login's password is the `token`.
- The app address (`url`) and the workspace id (shown in the connection snippet).

## Load everything

```python
import dlt
from phlo_sheetbase import sheetbase_source

pipeline = dlt.pipeline("sheetbase", destination="duckdb", dataset_name="lab")
pipeline.run(sheetbase_source(url="https://lab.example", workspace_id="…", token="…"))
```

Or set `SOURCES__SHEETBASE__URL`, `__WORKSPACE_ID` and `__TOKEN` (dlt's usual
config and secrets) and call `sheetbase_source()`. Options: `tables=[…]`,
`exclude=[…]`, `versions=False`.

## What you get

| Table                                | Holds                                                                                                                                                    |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<model>` (`samples`, `compound`, …) | The current records. Replaced when their Iceberg snapshot changes, so deleted records go too.                                                            |
| `<dataset>_live`                     | A dataset's working copy, loaded the same way.                                                                                                           |
| `<dataset>`                          | Saved versions, appended: each new version in full, tagged `_sheetbase_snapshot_id`, `_sheetbase_version`, `_sheetbase_saved_by`, `_sheetbase_saved_at`. |
| `sheetbase_columns`                  | Per column: label, unit, UCUM code, description and type.                                                                                                |
| `sheetbase_tables`                   | Per table: kind, key column, comment, snapshot loaded.                                                                                                   |

Each column also carries dlt column hints (`description`, `x-label`, `x-unit`,
`x-ucum`) for destinations that keep column comments.

**Incremental.** The snapshot loaded is kept in dlt state. A table whose
snapshot has not changed is not read at all; the next run costs the two small
meaning tables.

## In Phlo

Installing the package registers a `sheetbase` source connector with Phlo
(`phlo.plugins.sources`). An ingestion asset asks it for one table:

```python
from phlo_dlt import phlo_ingestion
from phlo_sheetbase.phlo_plugin import SheetbaseSourcePlugin

lab = SheetbaseSourcePlugin()
CONFIG = {"url": "https://lab.example", "workspace_id": "…", "token": "…"}

@phlo_ingestion(table_name="samples", unique_key="id", group="sheetbase")
def samples(partition_date: str):
    return lab.fetch_data({**CONFIG, "table": "samples"})
```

Use the table's key from `sheetbase_tables.primary_key` (`id` for models,
`row_id` for datasets). Phlo's Iceberg tables are written by Phlo; Trino and
Spark then read them in the usual way, which they cannot do with Sheetbase's
own https file addresses. That is why this loads through PyIceberg instead.

## Loading into Phlo's own Iceberg tables

Phlo's ingestion merges by key. That cannot remove a record deleted in
Sheetbase and it carries no column comments, so `phlo_sheetbase.phlo_load`
writes with the same table functions Phlo's table store uses
(`phlo_iceberg.tables`):

```python
from phlo_sheetbase import SheetbaseLake
from phlo_sheetbase.phlo_load import load_into_phlo

load_into_phlo(SheetbaseLake(url, workspace_id, token), namespace="sheetbase")
```

- Current tables are rewritten when their Sheetbase snapshot changed, so deletions follow.
- Saved dataset versions are appended with who saved them and when.
- Every column's comment is the lab's own line (label, unit, description) and the
  Sheetbase snapshot last loaded is kept as the table property
  `sheetbase.source-snapshot`, so nothing else needs to remember it.
- `sheetbase_columns` and `sheetbase_tables` are rewritten each run.

Needs `phlo-iceberg` and Phlo's usual `PHLO_ICEBERG_*` settings.

### Phlo "puddle" (DuckLake, no Docker)

`phlo init lab --stack puddle` is Phlo's one-person stack: DuckLake tables as
files in the project folder, a SQLite catalogue, DuckDB for queries. The same
call works there. Run it from the project folder; the table store is found from
Phlo's own capabilities (`store="ducklake"` or `store="iceberg"` forces one):

```python
load_into_phlo(SheetbaseLake(url, workspace_id, token), namespace="sheetbase")
```

Units and descriptions become `COMMENT ON COLUMN`, the Sheetbase snapshot last
loaded sits at the end of the table comment (`[sheetbase snapshot N]`), and the
history of each table stays in DuckLake's own snapshots. Check with
`phlo duckdb query "select * from sheetbase.sheetbase_columns"`.

For Phlo's own ingestion asset, `SheetbaseSourcePlugin.table_schema(config)`
returns the Arrow schema `@phlo.ingest.dlt(table_schema=...)` asks for.

Puddle is not in the 0.20.0 release on PyPI yet; it was tested from Phlo's
GitHub main branch. Install `phlo` and `phlo-ducklake` from there.

## Tested and not tested

Tested against a running Sheetbase and a Phlo lakehouse run as plain processes
(Nessie 0.110.2 as the Iceberg REST catalogue, Trino 476 on that catalogue, an
S3-compatible server, no Docker; `scripts/phlo-stack.sh`): the first load, a
load with nothing changed, an edited record, a deleted record, a new dataset
version; Trino then reading the rows, the units and descriptions as column
comments, and each version's author. Phlo discovering the connector, and its own
`phlo_dlt` staging step reading rows from it, were tested too.

Puddle was run the same way against a real `--stack puddle` project: first
load (35 tables), nothing changed (all skipped), an edited record, a deleted
record, a new dataset version with its author, units and descriptions as
column comments, and Phlo's own `phlo materialize` of an ingestion asset fed by
the connector.

Not tested: the pond stack (it needs Docker), Phlo's Dagster service and its asset graph, MinIO itself (a moto S3
server stood in for it), and Phlo's Postgres-backed settings store (its
in-memory backend was used). Phlo's Nessie also kept a single Iceberg snapshot
per table in that setup, so time travel in Phlo's tables was not checked.

## Development

```bash
uv run --with pytest --with duckdb --with-editable . python -m pytest -q
# live, against a running Sheetbase
SHEETBASE_URL=… SHEETBASE_WORKSPACE=… SHEETBASE_LAKE_TOKEN=… python -m pytest tests/test_live.py
```
