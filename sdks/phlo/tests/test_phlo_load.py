"""load_into_phlo against a fake lake and fake Phlo table functions."""

from __future__ import annotations

import sys
import types

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from phlo_sheetbase.client import TableInfo, Version
from phlo_sheetbase.meaning import parse_column_doc

pytest.importorskip("phlo_sheetbase.phlo_load")


class FakeLake:
    def __init__(self):
        self.snapshots = {"samples": 5, "ds": 7}
        self.rows = [("a", 1.0), ("b", 2.0)]

    def table_names(self):
        return ["ds", "samples"]

    def describe(self, name):
        if name == "samples":
            docs = {"id": "Record id", "conc": "Concentration | unit: mg/mL (UCUM mg/mL) | How much."}
            return TableInfo(name, "model_view", "id", "Current samples", self.snapshots[name],
                             {k: parse_column_doc(v) for k, v in docs.items()},
                             {"id": pa.string(), "conc": pa.float64()}, docs)
        docs = {"row_id": "Row", "reading": "Reading | unit: AU"}
        return TableInfo(name, "dataset", "row_id", "Saved versions", self.snapshots[name],
                         {k: parse_column_doc(v) for k, v in docs.items()},
                         {"row_id": pa.int64(), "reading": pa.float64()}, docs)

    def versions(self, name, after=None):
        v = [Version(6, 1_700_000_000_000, "Ana", 'Saved version "one"'),
             Version(7, 1_700_000_100_000, "Bo", 'Saved version "two"')]
        return [x for x in v if after is None or x.snapshot_id > after]

    def batches(self, name, snapshot_id=None):
        if name == "samples":
            ids, conc = zip(*self.rows) if self.rows else ((), ())
            yield pa.RecordBatch.from_pydict({"id": list(ids), "conc": list(conc)})
        else:
            yield pa.RecordBatch.from_pydict({"row_id": [1], "reading": [float(snapshot_id)]})


class FakePhlo:
    """Stands in for phlo_iceberg: remembers what was written and described."""

    def __init__(self):
        self.calls: list[tuple[str, str, int]] = []
        self.props: dict[str, dict[str, str]] = {}
        self.docs: dict[str, dict[str, str]] = {}
        self.added: list[list[str]] = []
        self.old_columns: set[str] = set()

    def install(self, monkeypatch):
        fake = self
        tables = types.ModuleType("phlo_iceberg.tables")
        tables.ensure_table = lambda name, schema, ref="main": None

        def write(kind):
            def inner(name, path, ref="main"):
                fake.calls.append((kind, name, pq.read_table(path).num_rows))
            return inner

        tables.append_to_table = write("append")
        tables.overwrite_table = write("overwrite")

        class Field:
            def __init__(self, name):
                self.name, self.doc = name, None

        class Tx:
            def __init__(self, name):
                self.name = name

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def update_schema(self):
                outer = self

                class S:
                    def __enter__(s):
                        return s

                    def __exit__(s, *a):
                        return False

                    def update_column(s, col, doc=None):
                        fake.docs.setdefault(outer.name, {})[col] = doc
                return S()

            def set_properties(self, p):
                fake.props.setdefault(self.name, {}).update(p)

        class Table:
            def __init__(self, name):
                self.name = name

            @property
            def properties(self):
                return fake.props.get(self.name, {})

            def update_schema(self):
                class S:
                    def __enter__(s):
                        return s

                    def __exit__(s, *a):
                        return False

                    def union_by_name(s, schema):
                        fake.added.append([f.name for f in schema if f.name not in fake.old_columns])
                        fake.old_columns.update(f.name for f in schema)
                return S()

            def schema(self):
                cols = {"samples": ["id", "conc"], "ds": ["row_id", "reading"]}.get(self.name.split(".")[1], [])
                cols = [c for c in cols if not fake.old_columns or c in fake.old_columns]
                return types.SimpleNamespace(fields=[Field(c) for c in cols])

            def transaction(self):
                return Tx(self.name)

        class Catalog:
            def load_table(self, name):
                return Table(name)

        catalog = types.ModuleType("phlo_iceberg.catalog")
        catalog.get_catalog = lambda ref="main": Catalog()
        pkg = types.ModuleType("phlo_iceberg")
        monkeypatch.setitem(sys.modules, "phlo_iceberg", pkg)
        monkeypatch.setitem(sys.modules, "phlo_iceberg.tables", tables)
        monkeypatch.setitem(sys.modules, "phlo_iceberg.catalog", catalog)


def test_loads_describes_and_remembers_the_snapshot(monkeypatch):
    from phlo_sheetbase.phlo_load import SNAPSHOT_PROPERTY, load_into_phlo

    phlo = FakePhlo()
    phlo.install(monkeypatch)
    lake = FakeLake()

    report = load_into_phlo(lake, store="iceberg")

    assert ("overwrite", "sheetbase.samples", 2) in phlo.calls
    assert [c for c in phlo.calls if c[0] == "append" and c[1] == "sheetbase.ds"] == [
        ("append", "sheetbase.ds", 1), ("append", "sheetbase.ds", 1)]
    assert phlo.docs["sheetbase.samples"]["conc"].startswith("Concentration | unit: mg/mL (UCUM mg/mL)")
    assert phlo.props["sheetbase.samples"][SNAPSHOT_PROPERTY] == "5"
    assert phlo.props["sheetbase.ds"][SNAPSHOT_PROPERTY] == "7"
    assert report.loaded["sheetbase_columns"] == 4

    # Nothing changed: no table rewritten, only the two small meaning tables.
    phlo.calls.clear()
    again = load_into_phlo(lake, store="iceberg")
    assert sorted(c[1] for c in phlo.calls) == ["sheetbase.sheetbase_columns", "sheetbase.sheetbase_tables"]
    assert sorted(again.skipped) == ["ds", "samples"]


def test_deleted_rows_follow_because_current_tables_are_rewritten(monkeypatch):
    from phlo_sheetbase.phlo_load import load_into_phlo

    phlo = FakePhlo()
    phlo.install(monkeypatch)
    lake = FakeLake()
    load_into_phlo(lake, store="iceberg")

    lake.snapshots["samples"] = 9
    lake.rows = [("a", 1.0)]
    phlo.calls.clear()
    load_into_phlo(lake, store="iceberg")
    assert ("overwrite", "sheetbase.samples", 1) in phlo.calls


def test_a_column_sheetbase_gained_is_added_to_the_existing_table(monkeypatch):
    from phlo_sheetbase.phlo_load import load_into_phlo

    lake = FakeLake()
    phlo = FakePhlo()
    phlo.install(monkeypatch)
    phlo.old_columns = {"id"}

    load_into_phlo(lake, store="iceberg", versions=False)

    assert "conc" in phlo.added[0]
