"""Tests for workflow, move and board wrappers."""
import json

import pytest

from sheetbase import AsyncSheetbaseClient, SheetbaseClient
from sheetbase.types import Record

from tests.conftest import BASE_URL, CREDENTIAL

SCOPES = ["lab:read", "schema:write", "projects:write"]


def body(route):
    return json.loads(route.calls.last.request.content)


class TestWorkflows:
    def test_get(self, mock_transport):
        route = mock_transport.post("/api/db/rpc/record_workflow").respond(
            200, json={"kind": "report", "statuses": []}
        )
        with SheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            workflow = client.workflows.get("report")
        assert workflow["kind"] == "report"
        assert body(route) == {"p_kind": "report"}

    def test_overview(self, mock_transport):
        route = mock_transport.post("/api/db/rpc/record_workflow_overview").respond(
            200, json={"kinds": []}
        )
        with SheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            assert client.workflows.overview() == {"kinds": []}
        assert body(route) == {}

    def test_preview_leaves_preset_out_unless_given(self, mock_transport):
        route = mock_transport.post("/api/db/rpc/record_workflow_preview").respond(
            200, json={"counts": []}
        )
        with SheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            client.workflows.preview("experiment")
            assert body(route) == {"p_kind": "experiment"}
            client.workflows.preview("experiment", "regulated")
            assert body(route) == {"p_kind": "experiment", "p_preset": "regulated"}

    def test_save_sends_the_whole_workflow(self, mock_transport):
        route = mock_transport.post("/api/db/rpc/save_record_workflow").respond(
            200, json={"version": 1, "recordsMoved": 0}
        )
        workflow = {"statuses": [{"label": "Writing up", "category": "active"}]}
        with SheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            client.workflows.save(
                "report",
                workflow,
                expected_version=0,
                remap={"archived": "published"},
                reason="tidy",
            )
        assert body(route) == {
            "p_kind": "report",
            "p_workflow": workflow,
            "p_expected_version": 0,
            "p_remap": {"archived": "published"},
            "p_reason": "tidy",
        }

    def test_apply_preset_and_remove(self, mock_transport):
        preset = mock_transport.post("/api/db/rpc/apply_record_workflow_preset").respond(200, json={})
        remove = mock_transport.post("/api/db/rpc/remove_record_workflow").respond(200, json={})
        with SheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            client.workflows.apply_preset("protocol", "simple", reason="why not")
            client.workflows.remove("protocol", remap={"a": "b"})
        assert body(preset) == {
            "p_kind": "protocol",
            "p_preset": "simple",
            "p_remap": None,
            "p_reason": "why not",
        }
        assert body(remove) == {"p_kind": "protocol", "p_remap": {"a": "b"}, "p_reason": None}


class TestMoveAndBoard:
    def test_move_returns_the_record(self, mock_transport, record_row):
        route = mock_transport.post("/api/db/rpc/move_record").respond(200, json=record_row)
        with SheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            record = client.records.move(record_row["id"], "in_progress", 7, reason="Reagent arrived")
        assert isinstance(record, Record)
        assert body(route) == {
            "p_record_id": record_row["id"],
            "p_to_status": "in_progress",
            "p_expected_metadata_version": 7,
            "p_reason": "Reagent arrived",
        }

    def test_board(self, mock_transport):
        route = mock_transport.post("/api/db/rpc/record_board").respond(
            200, json={"kind": "experiment", "columns": []}
        )
        with SheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            client.records.board("experiment", limit=10)
            assert body(route) == {"p_kind": "experiment", "p_project_id": None, "p_limit": 10}
            client.records.board("experiment", project_id="p1")
            assert body(route) == {"p_kind": "experiment", "p_project_id": "p1"}


@pytest.mark.asyncio
class TestAsync:
    async def test_workflows_move_board(self, mock_transport, record_row):
        get = mock_transport.post("/api/db/rpc/record_workflow").respond(200, json={"kind": "report"})
        move = mock_transport.post("/api/db/rpc/move_record").respond(200, json=[record_row])
        board = mock_transport.post("/api/db/rpc/record_board").respond(200, json={"columns": []})
        save = mock_transport.post("/api/db/rpc/save_record_workflow").respond(200, json={})
        async with AsyncSheetbaseClient(BASE_URL, CREDENTIAL, SCOPES) as client:
            assert (await client.workflows.get("report"))["kind"] == "report"
            record = await client.records.move(record_row["id"], "done", 1)
            await client.records.board("report", limit=5)
            await client.workflows.save("report", {"statuses": []}, expected_version=2)
        assert isinstance(record, Record)
        assert body(get) == {"p_kind": "report"}
        assert body(move)["p_to_status"] == "done"
        assert body(board) == {"p_kind": "report", "p_project_id": None, "p_limit": 5}
        assert body(save)["p_expected_version"] == 2
