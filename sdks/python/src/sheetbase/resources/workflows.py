"""Record workflows: read, preview, change and remove the status workflow a kind follows.

Every method returns the server's JSON as is. Read the ``category`` of a status,
never its key, to know what it means: a lab names its own statuses.

Reading needs ``lab:read``; changing a workflow needs ``schema:write`` and the
Workflows setting. Taking review or signatures away from a regulated lab is
refused for a token whoever it belongs to.
"""
from __future__ import annotations

from typing import Any, Literal, Optional

from sheetbase._http import AsyncHttpTransport, HttpTransport

WorkflowPreset = Literal["simple", "reviewed", "regulated"]


class WorkflowsResource:
    def __init__(self, transport: HttpTransport) -> None:
        self._transport = transport

    def get(self, kind: str) -> dict[str, Any]:
        """The workflow a kind follows (its own, the workspace default or the built-in one)."""
        return self._transport.post(
            "/api/db/rpc/record_workflow", json_body={"p_kind": kind}
        )

    def overview(self) -> dict[str, Any]:
        """Every kind with a workflow, what it follows and how many records it holds."""
        return self._transport.post("/api/db/rpc/record_workflow_overview", json_body={})

    def preview(
        self, kind: Optional[str] = None, preset: Optional[WorkflowPreset] = None
    ) -> dict[str, Any]:
        """Count records per status, and where a preset would move them. Changes nothing.

        ``kind=None`` is the workspace default.
        """
        body: dict[str, Any] = {"p_kind": kind}
        if preset is not None:
            body["p_preset"] = preset
        return self._transport.post("/api/db/rpc/record_workflow_preview", json_body=body)

    def save(
        self,
        kind: Optional[str],
        workflow: dict[str, Any],
        *,
        expected_version: Optional[int] = None,
        remap: Optional[dict[str, str]] = None,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        """Give a kind its own workflow, or change it, from the whole list of statuses.

        ``kind=None`` saves the workspace default. ``expected_version`` is the
        version you started from (0 when the kind follows the default); a stale
        one raises ``StaleVersionError``. ``remap`` maps a removed status key to
        the key its records move to.
        """
        return self._transport.post(
            "/api/db/rpc/save_record_workflow",
            json_body={
                "p_kind": kind,
                "p_workflow": workflow,
                "p_expected_version": expected_version,
                "p_remap": remap,
                "p_reason": reason,
            },
        )

    def apply_preset(
        self,
        kind: str,
        preset: WorkflowPreset,
        *,
        remap: Optional[dict[str, str]] = None,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        """Replace what a kind follows with ``simple``, ``reviewed`` or ``regulated``."""
        return self._transport.post(
            "/api/db/rpc/apply_record_workflow_preset",
            json_body={
                "p_kind": kind,
                "p_preset": preset,
                "p_remap": remap,
                "p_reason": reason,
            },
        )

    def remove(
        self,
        kind: str,
        *,
        remap: Optional[dict[str, str]] = None,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        """Drop a kind's own workflow so it follows the workspace default."""
        return self._transport.post(
            "/api/db/rpc/remove_record_workflow",
            json_body={"p_kind": kind, "p_remap": remap, "p_reason": reason},
        )


class AsyncWorkflowsResource:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def get(self, kind: str) -> dict[str, Any]:
        return await self._t.post("/api/db/rpc/record_workflow", json_body={"p_kind": kind})

    async def overview(self) -> dict[str, Any]:
        return await self._t.post("/api/db/rpc/record_workflow_overview", json_body={})

    async def preview(
        self, kind: Optional[str] = None, preset: Optional[WorkflowPreset] = None
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"p_kind": kind}
        if preset is not None:
            body["p_preset"] = preset
        return await self._t.post("/api/db/rpc/record_workflow_preview", json_body=body)

    async def save(
        self,
        kind: Optional[str],
        workflow: dict[str, Any],
        *,
        expected_version: Optional[int] = None,
        remap: Optional[dict[str, str]] = None,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._t.post(
            "/api/db/rpc/save_record_workflow",
            json_body={
                "p_kind": kind,
                "p_workflow": workflow,
                "p_expected_version": expected_version,
                "p_remap": remap,
                "p_reason": reason,
            },
        )

    async def apply_preset(
        self,
        kind: str,
        preset: WorkflowPreset,
        *,
        remap: Optional[dict[str, str]] = None,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._t.post(
            "/api/db/rpc/apply_record_workflow_preset",
            json_body={
                "p_kind": kind,
                "p_preset": preset,
                "p_remap": remap,
                "p_reason": reason,
            },
        )

    async def remove(
        self,
        kind: str,
        *,
        remap: Optional[dict[str, str]] = None,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._t.post(
            "/api/db/rpc/remove_record_workflow",
            json_body={"p_kind": kind, "p_remap": remap, "p_reason": reason},
        )
