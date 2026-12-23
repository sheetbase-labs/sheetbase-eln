"""Load Sheetbase open tables into Phlo's own Iceberg tables.

Phlo's ingestion merges by key, which cannot remove a record deleted in
Sheetbase and carries no column comments. This loader uses the same table
functions Phlo's table store uses (``phlo_iceberg.tables``) and adds both:

- Current tables (a model's records, a dataset's ``_live`` copy) are rewritten
  when their Sheetbase snapshot changed, so deletions follow.
- Saved dataset versions are appended, each tagged with who saved it.
- Every column's comment is the lab's own line (label, unit, description), so
  Trino's ``DESCRIBE`` and ``SHOW CREATE TABLE`` explain the data.
- The Sheetbase snapshot last loaded is kept as a table property
  (``sheetbase.source-snapshot``), so the loader needs no state of its own.

Needs ``phlo-iceberg`` and a reachable Phlo catalogue (the usual
``PHLO_ICEBERG_*`` settings).
"""

from __future__ import annotations

import tempfile
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

import pyarrow as pa
import pyarrow.parquet as pq

from .client import SheetbaseLake, TableInfo
from .source import KIND_VERSIONS, _iso

SNAPSHOT_PROPERTY = "sheetbase.source-snapshot"


@dataclass
class LoadReport:
    loaded: dict[str, int] = field(default_factory=dict)
    skipped: list[str] = field(default_factory=list)


def _with_load_columns(table: pa.Table, load_id: str) -> pa.Table:
    # Phlo's table stores require these two columns on every table.
    ids = pa.array([str(uuid.uuid4()) for _ in range(table.num_rows)], pa.string())
    table = table.append_column(pa.field("_dlt_load_id", pa.string(), nullable=False),
                                pa.array([load_id] * table.num_rows, pa.string()))
    return table.append_column(pa.field("_dlt_id", pa.string(), nullable=False), ids)


def _write(table: pa.Table, directory: Path, name: str) -> Path:
    path = directory / f"{name}.parquet"
    pq.write_table(table, path)
    return path


def _meaning_rows(infos: list[TableInfo]) -> tuple[pa.Table, pa.Table]:
    columns = pa.Table.from_pylist([
        {
            "table_name": i.name, "column_name": c, "ordinal": n,
            "label": m.label, "unit": m.unit, "ucum": m.ucum,
            "description": m.description, "data_type": str(i.arrow_types.get(c)),
        }
        for i in infos for n, (c, m) in enumerate(i.columns.items(), start=1)
    ])
    tables = pa.Table.from_pylist([
        {"table_name": i.name, "kind": i.kind, "primary_key": i.primary_key,
         "comment": i.comment, "current_snapshot_id": i.snapshot_id}
        for i in infos
    ])
    return columns, tables


def _read(lake: SheetbaseLake, name: str, snapshot_id: int | None) -> pa.Table:
    # An empty table still has its columns.
    schema = pa.schema([pa.field(n, t) for n, t in lake.describe(name).arrow_types.items()])
    return pa.Table.from_batches(list(lake.batches(name, snapshot_id)), schema=schema)


def _remembered(table_name: str) -> int | None:
    from phlo_iceberg.catalog import get_catalog

    try:
        value = get_catalog().load_table(table_name).properties.get(SNAPSHOT_PROPERTY)
    except Exception:
        return None
    return int(value) if value else None


def _describe(table_name: str, docs: dict[str, str | None], comment: str | None, snapshot: int | None) -> None:
    """Put the lab's words on the Iceberg table: column comments, table comment, loaded snapshot."""
    from phlo_iceberg.catalog import get_catalog

    table = get_catalog().load_table(table_name)
    existing = {f.name: f.doc for f in table.schema().fields}
    changed = {n: d for n, d in docs.items() if d and n in existing and existing[n] != d}

    with table.transaction() as tx:
        if changed:
            with tx.update_schema() as schema:
                for name, doc in changed.items():
                    schema.update_column(name, doc=doc)
        props = {}
        if comment:
            props["comment"] = comment
        if snapshot is not None:
            props[SNAPSHOT_PROPERTY] = str(snapshot)
        if props:
            tx.set_properties(props)


def load_into_phlo(
    lake: SheetbaseLake,
    *,
    namespace: str = "sheetbase",
    tables: Iterable[str] | None = None,
    exclude: Iterable[str] = (),
    versions: bool = True,
    ref: str = "main",
) -> LoadReport:
    """Bring changed Sheetbase tables into ``<namespace>.<table>`` in Phlo."""
    from phlo_iceberg.tables import append_to_table, ensure_table, overwrite_table

    wanted = set(tables) if tables is not None else None
    skipped = set(exclude)
    report = LoadReport()
    infos: list[TableInfo] = []
    load_id = f"{datetime.now(timezone.utc).timestamp():.6f}"

    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)

        def put(name: str, arrow: pa.Table, *, append: bool, info: TableInfo | None, snapshot: int | None) -> None:
            full = f"{namespace}.{name}"
            path = _write(_with_load_columns(arrow, load_id), directory, f"{name}-{uuid.uuid4().hex[:6]}")
            ensure_table(full, pq.read_schema(path), ref=ref)
            (append_to_table if append else overwrite_table)(full, path, ref=ref)
            report.loaded[name] = report.loaded.get(name, 0) + arrow.num_rows
            if info is not None:
                _describe(full, info.docs, info.comment, snapshot)

        for name in lake.table_names():
            if name in skipped or (wanted is not None and name not in wanted):
                continue
            info = lake.describe(name)
            infos.append(info)
            seen = _remembered(f"{namespace}.{name}")

            if info.kind == KIND_VERSIONS:
                if not versions:
                    continue
                new = lake.versions(name, after=seen)
                if not new:
                    report.skipped.append(name)
                for version in new:
                    arrow = _read(lake, name, version.snapshot_id)
                    tags = {
                        "_sheetbase_snapshot_id": version.snapshot_id,
                        "_sheetbase_version": version.message,
                        "_sheetbase_saved_by": version.saved_by,
                        "_sheetbase_saved_at": _iso(version.saved_at_ms),
                    }
                    for key, value in tags.items():
                        arrow = arrow.append_column(key, pa.array([value] * arrow.num_rows))
                    put(name, arrow, append=True, info=info, snapshot=version.snapshot_id)
            elif info.snapshot_id is not None and info.snapshot_id != seen:
                arrow = _read(lake, name, info.snapshot_id)
                put(name, arrow, append=False, info=info, snapshot=info.snapshot_id)
            else:
                report.skipped.append(name)

        columns, tables_ = _meaning_rows(infos)
        put("sheetbase_columns", columns, append=False, info=None, snapshot=None)
        put("sheetbase_tables", tables_, append=False, info=None, snapshot=None)

    return report
