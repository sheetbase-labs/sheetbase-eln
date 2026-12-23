"""Against a running Sheetbase AND the Phlo stack (scripts/phlo-stack.sh up).

Set SHEETBASE_URL, SHEETBASE_WORKSPACE, SHEETBASE_LAKE_TOKEN and PHLO_STACK_TRINO
(host:port, e.g. localhost:8080), and source `scripts/phlo-stack.sh env`.
Skipped otherwise."""

import os

import pytest

URL = os.environ.get("SHEETBASE_URL")
WS = os.environ.get("SHEETBASE_WORKSPACE")
TOKEN = os.environ.get("SHEETBASE_LAKE_TOKEN")
TRINO = os.environ.get("PHLO_STACK_TRINO")

pytestmark = pytest.mark.skipif(
    not (URL and WS and TOKEN and TRINO), reason="no live Sheetbase and Phlo stack configured"
)


def test_trino_reads_what_phlo_loaded_with_its_meaning():
    trino = pytest.importorskip("trino")
    from phlo_sheetbase import SheetbaseLake
    from phlo_sheetbase.phlo_load import load_into_phlo

    load_into_phlo(SheetbaseLake(URL, WS, TOKEN), namespace="sheetbase_test")

    host, port = TRINO.split(":")
    cur = trino.dbapi.connect(host=host, port=int(port), user="test", catalog="iceberg",
                              schema="sheetbase_test").cursor()
    cur.execute("select count(*) from sheetbase_columns where unit is not null")
    assert cur.fetchone()[0] > 0
    cur.execute("select count(*) from information_schema.columns "
                "where table_schema = 'sheetbase_test' and comment like '%unit:%'")
    assert cur.fetchone()[0] > 0
