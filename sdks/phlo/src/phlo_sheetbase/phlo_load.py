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

It writes to whichever table store the Phlo project uses: Iceberg on Nessie
(the lake stack, with ``phlo-iceberg``) or DuckLake (the puddle and pond
stacks, with ``phlo-ducklake``). Run it from the project folder so Phlo finds
its configuration.
"""

from __future__ import annotations

import re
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


class _IcebergStore:
    """Phlo's lake stack: Iceberg tables in Nessie."""

    def __init__(self, ref: str) -> None:
        from phlo_iceberg import tables

        self.ref = ref
        self._tables = tables

    def ensure(self, name: str, schema: pa.Schema) -> None:
        """Create the table, or add the columns Sheetbase has gained since."""
        from phlo_iceberg.catalog import get_catalog

        try:
            table = get_catalog().load_table(name)
        except Exception:
            self._tables.ensure_table(name, schema, ref=self.ref)
            return

        have = {f.name for f in table.schema().fields}
        if any(f.name not in have for f in schema):
            with table.update_schema() as update:
                update.union_by_name(schema)

    def write(self, name: str, path: Path, *, append: bool) -> None:
        (self._tables.append_to_table if append else self._tables.overwrite_table)(
            name, path, ref=self.ref
        )

    def remembered(self, name: str) -> int | None:
        from phlo_iceberg.catalog import get_catalog

        try:
            value = get_catalog().load_table(name).properties.get(SNAPSHOT_PROPERTY)
        except Exception:
            return None
        return int(value) if value else None

    def describe(self, name: str, docs: dict[str, str | None], comment: str | None, snapshot: int | None) -> None:
        """Column comments, table comment and the loaded snapshot."""
        from phlo_iceberg.catalog import get_catalog

        table = get_catalog().load_table(name)
        existing = {f.name: f.doc for f in table.schema().fields}
        changed = {n: d for n, d in docs.items() if d and n in existing and existing[n] != d}

        with table.transaction() as tx:
            if changed:
                with tx.update_schema() as schema:
                    for column, doc in changed.items():
                        schema.update_column(column, doc=doc)
            props = {}
            if comment:
                props["comment"] = comment
            if snapshot is not None:
                props[SNAPSHOT_PROPERTY] = str(snapshot)
            if props:
                tx.set_properties(props)


_LOADED = re.compile(r"\[sheetbase snapshot (\d+)\]\s*$")


class _DuckLakeStore:
    """Phlo's puddle and pond stacks: DuckLake tables.

    DuckLake has no table properties, so the loaded snapshot ends the table
    comment: ``... [sheetbase snapshot 59]``.
    """

    def __init__(self) -> None:
        from phlo_ducklake.resource import DuckLakeResource

        self.resource = DuckLakeResource()

    def _qualified(self, name: str) -> tuple[str, str, str]:
        namespace, table = name.split(".", 1)
        return self.resource.catalog_name, namespace, table

    def ensure(self, name: str, schema: pa.Schema) -> None:
        """Create the table, or add the columns Sheetbase has gained since."""
        if not self.resource.table_exists(name):
            self.resource.ensure_table(table_name=name, schema=schema)
            return

        catalog, namespace, table = self._qualified(name)
        path = ".".join(_ident(p) for p in (catalog, namespace, table))

        with self.resource.connect() as conn:
            have = {
                row[0]
                for row in conn.execute(
                    "SELECT column_name FROM duckdb_columns() "
                    "WHERE database_name = ? AND schema_name = ? AND table_name = ?",
                    [catalog, namespace, table],
                ).fetchall()
            }
            missing = [f.name for f in schema if f.name not in have]
            if not missing:
                return

            # DuckDB names the types of an empty Arrow table for us.
            empty = schema.empty_table()  # noqa: F841 - read by DuckDB below
            types = {row[0]: row[1] for row in conn.execute("DESCRIBE SELECT * FROM empty").fetchall()}
            for column in missing:
                conn.execute(f"ALTER TABLE {path} ADD COLUMN {_ident(column)} {types[column]}")

    def write(self, name: str, path: Path, *, append: bool) -> None:
        (self.resource.append_parquet if append else self.resource.overwrite_parquet)(
            table_name=name, data_path=path
        )

    def remembered(self, name: str) -> int | None:
        catalog, namespace, table = self._qualified(name)
        if not self.resource.table_exists(name):
            return None
        with self.resource.connect(read_only=True) as conn:
            row = conn.execute(
                "SELECT comment FROM duckdb_tables() "
                "WHERE database_name = ? AND schema_name = ? AND table_name = ?",
                [catalog, namespace, table],
            ).fetchone()
        found = _LOADED.search(row[0]) if row and row[0] else None
        return int(found.group(1)) if found else None

    def describe(self, name: str, docs: dict[str, str | None], comment: str | None, snapshot: int | None) -> None:
        catalog, namespace, table = self._qualified(name)
        path = ".".join(_ident(p) for p in (catalog, namespace, table))
        text = " ".join(p for p in (comment, f"[sheetbase snapshot {snapshot}]" if snapshot is not None else None) if p)

        with self.resource.connect() as conn:
            if text:
                conn.execute(f"COMMENT ON TABLE {path} IS {_literal(text)}")
            for column, doc in docs.items():
                if doc:
                    conn.execute(f"COMMENT ON COLUMN {path}.{_ident(column)} IS {_literal(doc)}")


def _ident(value: str) -> str:
    return '"' + value.replace('"', '""') + '"'


def _literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _store(kind: str | None, ref: str) -> _IcebergStore | _DuckLakeStore:
    """The table store the Phlo project uses, unless one is named."""
    if kind is None:
        from phlo.application.discovery import discover_capabilities
        from phlo.capabilities import resolve_capability

        discover_capabilities()
        found = resolve_capability("table_store")
        kind = found.name if found else "iceberg"

    if kind == "ducklake":
        return _DuckLakeStore()
    if kind == "iceberg":
        return _IcebergStore(ref)
    raise ValueError(f"No loader for the {kind!r} table store; use iceberg or ducklake")


def _read(lake: SheetbaseLake, name: str, snapshot_id: int | None) -> pa.Table:
    # An empty table still has its columns.
    schema = pa.schema([pa.field(n, t) for n, t in lake.describe(name).arrow_types.items()])
    return pa.Table.from_batches(list(lake.batches(name, snapshot_id)), schema=schema)


def load_into_phlo(
    lake: SheetbaseLake,
    *,
    namespace: str = "sheetbase",
    tables: Iterable[str] | None = None,
    exclude: Iterable[str] = (),
    versions: bool = True,
    store: str | None = None,
    ref: str = "main",
) -> LoadReport:
    """Bring changed Sheetbase tables into ``<namespace>.<table>`` in Phlo.

    ``store`` is ``"iceberg"`` or ``"ducklake"``; by default the one the Phlo
    project is set up with.
    """
    target = _store(store, ref)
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
            target.ensure(full, pq.read_schema(path))
            target.write(full, path, append=append)
            report.loaded[name] = report.loaded.get(name, 0) + arrow.num_rows
            if info is not None:
                target.describe(full, info.docs, info.comment, snapshot)

        for name in lake.table_names():
            if name in skipped or (wanted is not None and name not in wanted):
                continue
            info = lake.describe(name)
            infos.append(info)
            seen = target.remembered(f"{namespace}.{name}")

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
                put(name, _read(lake, name, info.snapshot_id), append=False, info=info, snapshot=info.snapshot_id)
            else:
                report.skipped.append(name)

        columns, tables_ = _meaning_rows(infos)
        put("sheetbase_columns", columns, append=False, info=None, snapshot=None)
        put("sheetbase_tables", tables_, append=False, info=None, snapshot=None)

    return report
