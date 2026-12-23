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

## Tested and not tested

Tested against a running Sheetbase: first load, a load with nothing changed
(no table read), a changed record, a new dataset version; Phlo discovering the
connector; Phlo's own `phlo_dlt` staging step reading rows from it. Not tested
here: Phlo's Nessie, MinIO, Trino and Dagster services (they need Docker), so
the final merge into Phlo's Iceberg tables and the column comments on that
table store are unverified.

## Development

```bash
uv run --with pytest --with duckdb --with-editable . python -m pytest -q
# live, against a running Sheetbase
SHEETBASE_URL=… SHEETBASE_WORKSPACE=… SHEETBASE_LAKE_TOKEN=… python -m pytest tests/test_live.py
```
