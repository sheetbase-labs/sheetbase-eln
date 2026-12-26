"""Asynchronous Sheetbase client.

Mirrors :class:`sheetbase.SheetbaseClient` but all resource methods are
coroutines. Uses ``httpx.AsyncClient`` under the hood.

Usage::

    import asyncio
    from sheetbase import AsyncSheetbaseClient

    async def main():
        async with AsyncSheetbaseClient(
            base_url="https://app.sheetbase.co.uk",
            credential="sb_...",
            scopes=["datasets:read"],
        ) as client:
            projects = await client.projects.list()
            page = await client.datasets.query_rows(dataset_id="...")
            df = page.to_dataframe()

    asyncio.run(main())
"""
from __future__ import annotations

import asyncio
import re
import uuid as _uuid
from collections.abc import AsyncIterator
from typing import Any, Optional, Sequence

import httpx

from sheetbase._generated import AsyncLabAreas, AsyncRpc, AsyncTables
from sheetbase._http import AsyncHttpTransport, TableHead
from sheetbase._version import API_VERSION, __version__
from sheetbase._pipeline_source import apply_step_source, check_source, dataset_numbers
from sheetbase._query_result import (
    DatasetRowPage,
    DatasetVersionRowPage,
    MeasurementResultPage,
    SearchPage,
)
from sheetbase.errors import NotFoundError, StaleVersionError
from sheetbase.resources.files import AsyncFilesResource
from sheetbase.resources.reports import AsyncReportsResource
from sheetbase.resources.workflows import AsyncWorkflowsResource
from sheetbase.resources.lookups import AsyncLookupsResource
from sheetbase.resources.plans import AsyncPlansResource
from sheetbase.resources.pipelines import VersionFileError
from sheetbase.resources.datasets import DatasetRowBatch, _rows_to_dataframe
from sheetbase.types import (
    CommitResult,
    Dataset,
    DatasetVersion,
    Project,
    Record,
    SchemaField,
    SearchResult,
    SheetInstance,
    ValidationResult,
)


class AsyncSheetbaseClient:
    """Asynchronous Sheetbase API client."""

    def __init__(
        self,
        base_url: str,
        credential: str,
        scopes: Sequence[str],
        *,
        timeout: float = 30.0,
        client: Optional[httpx.AsyncClient] = None,
    ) -> None:
        self._transport = AsyncHttpTransport(
            base_url=base_url,
            credential=credential,
            scopes=scopes,
            timeout=timeout,
            client=client,
        )

        self.projects = AsyncProjects(self._transport)
        self.records = AsyncRecords(self._transport)
        self.datasets = AsyncDatasets(self._transport)
        self.sheets = AsyncSheets(self._transport)
        self.search = AsyncSearch(self._transport)
        self.catalogues = AsyncCatalogues(self._transport)
        self.agent_operations = AsyncAgentOperations(self._transport)
        self.lookups = AsyncLookupsResource(self._transport)
        self.plans = AsyncPlansResource(self._transport)
        self.webhooks = AsyncWebhooks(self._transport)
        self.facility = AsyncFacility(self._transport)
        self.pipelines = AsyncPipelines(self._transport)
        self.people = AsyncPeople(self._transport)
        self.plugins = AsyncPlugins(self._transport)
        self.files = AsyncFilesResource(self._transport)
        self.reports = AsyncReportsResource(self._transport)
        self.workflows = AsyncWorkflowsResource(self._transport)

        #: Every public table, typed from the OpenAPI contract.
        self.tables = AsyncTables(self._transport)
        #: Every public RPC as a typed async method (also callable for raw access).
        self.rpc = AsyncRpc(self._transport)
        # The lab areas as namespaces over the typed RPCs, e.g. client.samples.register_samples(...),
        # client.shipments.create_shipment(...), client.reviews.approve_review(...).
        _areas = AsyncLabAreas(self.rpc)
        self.samples = _areas.samples
        self.storage = _areas.storage
        self.materials = _areas.materials
        self.instruments = _areas.instruments
        self.shipments = _areas.shipments
        self.studies = _areas.studies
        self.reviews = _areas.reviews
        self.plates = _areas.plates
        self.analyses = _areas.analyses
        self.comments = _areas.comments

    @property
    def version(self) -> str:
        return __version__

    @property
    def api_version(self) -> str:
        return API_VERSION

    async def table_get(self, resource: str, *, params: Optional[dict[str, Any]] = None) -> Any:
        return await self._transport.get(f"/api/db/{resource}", params=params)

    async def table_post(
        self,
        resource: str,
        *,
        params: Optional[dict[str, Any]] = None,
        json_body: Optional[dict[str, Any]] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> Any:
        return await self._transport.post(
            f"/api/db/{resource}",
            params=params,
            json_body=json_body,
            headers=headers,
        )

    async def table_patch(
        self,
        resource: str,
        *,
        params: Optional[dict[str, Any]] = None,
        json_body: Optional[dict[str, Any]] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> Any:
        return await self._transport.patch(
            f"/api/db/{resource}",
            params=params,
            json_body=json_body,
            headers=headers,
        )

    async def table_head(
        self,
        resource: str,
        *,
        params: Optional[dict[str, Any]] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> TableHead:
        return await self._transport.head(
            f"/api/db/{resource}", params=params, headers=headers
        )

    async def close(self) -> None:
        await self._transport.close()

    async def __aenter__(self) -> AsyncSheetbaseClient:
        return self

    async def __aexit__(self, *args: Any) -> None:
        await self.close()


# ── Async resource classes ──────────────────────────────────────────────


class AsyncProjects:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list(
        self,
        *,
        select: Optional[str] = None,
        order: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[Project]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if select:
            params["select"] = select
        if order:
            params["order"] = order
        rows = await self._t.get("/api/db/projects", params=params)
        return [Project.from_dict(r) for r in rows]

    async def get(self, project_id: str) -> Project:
        rows = await self._t.get("/api/db/projects", params={"id": f"eq.{project_id}", "limit": 1})
        if not rows:
            raise NotFoundError("not_found", f"Project {project_id} not found.")
        return Project.from_dict(rows[0])

    async def create(self, title: str) -> Project:
        result = await self._t.post("/api/db/rpc/create_project", json_body={"p_title": title})
        if isinstance(result, list):
            return Project.from_dict(result[0])
        return Project.from_dict(result)


class AsyncRecords:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list(
        self,
        *,
        kind: Optional[str] = None,
        project_id: Optional[str] = None,
        select: Optional[str] = None,
        order: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[Record]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if kind:
            params["kind"] = f"eq.{kind}"
        if project_id:
            params["project_id"] = f"eq.{project_id}"
        if select:
            params["select"] = select
        if order:
            params["order"] = order
        rows = await self._t.get("/api/db/records", params=params)
        return [Record.from_dict(r) for r in rows]

    async def get(self, record_id: str) -> Record:
        rows = await self._t.get("/api/db/records", params={"id": f"eq.{record_id}", "limit": 1})
        if not rows:
            raise NotFoundError("not_found", f"Record {record_id} not found.")
        return Record.from_dict(rows[0])

    def address(self, record_id: str) -> str:
        """The record's lasting web address (see the sync client)."""
        return f"{self._t.base_url}/records/{record_id.lower()}"

    async def get_linked_data(self, record_id: str, *, jsonld: bool = True) -> dict[str, Any]:
        """The record as JSON-LD (or plain JSON) from its address."""
        accept = "application/ld+json" if jsonld else "application/json"
        return await self._t.get(f"/records/{record_id.lower()}", headers={"Accept": accept})

    async def create(
        self,
        *,
        project_id: str,
        kind: str,
        title: str,
        status: str,
        tags: Optional[list[str]] = None,
        properties: Optional[dict[str, Any]] = None,
    ) -> Record:
        result = await self._t.post(
            "/api/db/rpc/create_record",
            json_body={
                "p_project_id": project_id,
                "p_kind": kind,
                "p_title": title,
                "p_status": status,
                "p_tags": tags or [],
                "p_properties": properties or {},
            },
        )
        if isinstance(result, list):
            return Record.from_dict(result[0])
        return Record.from_dict(result)

    async def archive(self, record_id: str, expected_metadata_version: int) -> Any:
        return await self._t.post("/api/db/rpc/archive_record", json_body={
            "p_record_id": record_id, "p_expected_metadata_version": expected_metadata_version})

    async def restore(self, record_id: str, expected_metadata_version: int) -> Any:
        return await self._t.post("/api/db/rpc/restore_record", json_body={
            "p_record_id": record_id, "p_expected_metadata_version": expected_metadata_version})

    async def move(self, record_id: str, to_status: str, expected_metadata_version: int,
                   *, reason: Optional[str] = None) -> Record:
        result = await self._t.post("/api/db/rpc/move_record", json_body={
            "p_record_id": record_id, "p_to_status": to_status,
            "p_expected_metadata_version": expected_metadata_version, "p_reason": reason})
        if isinstance(result, list):
            return Record.from_dict(result[0])
        return Record.from_dict(result)

    async def board(self, kind: str, *, project_id: Optional[str] = None,
                    limit: Optional[int] = None) -> dict[str, Any]:
        body: dict[str, Any] = {"p_kind": kind, "p_project_id": project_id}
        if limit is not None:
            body["p_limit"] = limit
        return await self._t.post("/api/db/rpc/record_board", json_body=body)

    async def transition_status(self, record_id: str, target_status: str,
                                expected_metadata_version: int) -> Any:
        return await self._t.post("/api/db/rpc/transition_record_status", json_body={
            "p_record_id": record_id, "p_target_status": target_status,
            "p_expected_metadata_version": expected_metadata_version})

    async def create_link(self, *, source_record_id: str, target_kind: str,
                          target_identifier: str, link_type: str,
                          target_record_id: Optional[str] = None,
                          label: Optional[str] = None) -> Any:
        return await self._t.post("/api/db/rpc/create_record_link", json_body={
            "p_source_record_id": source_record_id, "p_target_kind": target_kind,
            "p_target_identifier": target_identifier, "p_link_type": link_type,
            "p_target_record_id": target_record_id, "p_label": label})


class AsyncDatasets:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list(
        self,
        *,
        select: Optional[str] = None,
        order: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[Dataset]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if select:
            params["select"] = select
        if order:
            params["order"] = order
        rows = await self._t.get("/api/db/datasets", params=params)
        return [Dataset.from_dict(r) for r in rows]

    async def get(self, dataset_id: str) -> Dataset:
        rows = await self._t.get("/api/db/datasets", params={"id": f"eq.{dataset_id}", "limit": 1})
        if not rows:
            raise NotFoundError("not_found", f"Dataset {dataset_id} not found.")
        return Dataset.from_dict(rows[0])

    async def create(
        self,
        *,
        workspace_id: str,
        schema_version_id: str,
        name: str,
        description: Optional[str] = None,
        primary_project_id: Optional[str] = None,
    ) -> Dataset:
        body: dict[str, Any] = {
            "workspace_id": workspace_id,
            "schema_version_id": schema_version_id,
            "name": name,
        }
        if description is not None:
            body["description"] = description
        if primary_project_id is not None:
            body["primary_project_id"] = primary_project_id
        rows = await self._t.post(
            "/api/db/datasets",
            json_body=body,
            headers={"Prefer": "return=representation"},
        )
        if isinstance(rows, list):
            return Dataset.from_dict(rows[0])
        return Dataset.from_dict(rows)

    async def query_rows(
        self,
        dataset_id: str,
        *,
        filters: Optional[list[dict[str, Any]]] = None,
        sort: Optional[dict[str, str]] = None,
        limit: int = 200,
        offset: int = 0,
    ) -> DatasetRowPage:
        body: dict[str, Any] = {
            "p_dataset_id": dataset_id,
            "p_limit": limit,
            "p_offset": offset,
        }
        p_query: dict[str, Any] = {}
        if filters:
            p_query["filters"] = filters
        if sort:
            p_query["sort"] = sort
        if p_query:
            body["p_query"] = p_query
        result = await self._t.post("/api/db/rpc/query_dataset_rows", json_body=body)
        return DatasetRowPage(result)

    async def measurement_table_sources(
        self, measurement_table_id: str, *, include_subtypes: bool = True
    ) -> list[dict[str, Any]]:
        """The datasets (and their snapshots) that hold a measurement table."""
        return await self._t.post(
            "/api/db/rpc/measurement_table_sources",
            json_body={
                "p_schema_definition_id": measurement_table_id,
                "p_include_subtypes": include_subtypes,
            },
        )

    async def query_measurement_table(
        self,
        measurement_table_id: str,
        *,
        mode: str = "live",
        datasets: Optional[list[str]] = None,
        pins: Optional[dict[str, str]] = None,
        include_subtypes: bool = True,
        record_id: Optional[str] = None,
        filters: Optional[list[dict[str, Any]]] = None,
        sort: Optional[dict[str, str]] = None,
        limit: int = 200,
        offset: int = 0,
    ) -> MeasurementResultPage:
        """Read one kind of result across every dataset you can open.

        ``mode`` is ``"live"`` or ``"latest_snapshot"``; ``pins`` maps a dataset
        id to the snapshot id to read it at. Each row says which dataset and
        snapshot it came from.
        """
        p_query: dict[str, Any] = {"mode": mode}
        if datasets:
            p_query["datasets"] = datasets
        if pins:
            p_query["pins"] = pins
        if not include_subtypes:
            p_query["includeSubtypes"] = False
        if record_id:
            p_query["recordId"] = record_id
        if filters:
            p_query["filters"] = filters
        if sort:
            p_query["sort"] = sort
        result = await self._t.post(
            "/api/db/rpc/query_measurement_table_rows",
            json_body={
                "p_schema_definition_id": measurement_table_id,
                "p_query": p_query,
                "p_limit": limit,
                "p_offset": offset,
            },
        )
        return MeasurementResultPage(result)

    async def query_version_rows(
        self,
        dataset_version_id: str,
        *,
        limit: int = 200,
        offset: int = 0,
    ) -> DatasetVersionRowPage:
        body: dict[str, Any] = {
            "p_dataset_version_id": dataset_version_id,
            "p_limit": limit,
            "p_offset": offset,
        }
        result = await self._t.post("/api/db/rpc/query_dataset_version_rows", json_body=body)
        return DatasetVersionRowPage(result)

    async def validate_rows(
        self,
        dataset_id: str,
        expected_dataset_revision: int,
        rows: Sequence[dict[str, Any]] | DatasetRowBatch,
    ) -> ValidationResult:
        payload = rows.to_payload() if isinstance(rows, DatasetRowBatch) else list(rows)
        result = await self._t.post(
            "/api/db/rpc/validate_dataset_row_batch",
            json_body={
                "p_dataset_id": dataset_id,
                "p_expected_dataset_revision": expected_dataset_revision,
                "p_rows": payload,
            },
        )
        return ValidationResult.from_dict(result)

    async def commit_rows(
        self,
        dataset_id: str,
        expected_revision: int,
        rows: Sequence[dict[str, Any]] | DatasetRowBatch,
        *,
        idempotency_key: Optional[str] = None,
        retry_on_stale: bool = True,
        max_retries: int = 3,
    ) -> CommitResult:
        payload = rows.to_payload() if isinstance(rows, DatasetRowBatch) else list(rows)
        key = idempotency_key or str(_uuid.uuid4())
        attempt = 0
        current_revision = expected_revision
        current_key = key
        while True:
            try:
                result = await self._t.post(
                    "/api/db/rpc/commit_dataset_row_batch",
                    json_body={
                        "p_dataset_id": dataset_id,
                        "p_expected_dataset_revision": current_revision,
                        "p_rows": payload,
                        "p_idempotency_key": current_key,
                    },
                )
                return CommitResult.from_dict(result)
            except StaleVersionError:
                if not retry_on_stale or attempt >= max_retries:
                    raise
                attempt += 1
                ds = await self.get(dataset_id)
                current_revision = ds.revision
                current_key = str(_uuid.uuid4())

    async def snapshot(
        self,
        dataset_id: str,
        expected_revision: int,
        label: str,
    ) -> DatasetVersion:
        result = await self._t.post(
            "/api/db/rpc/snapshot_dataset",
            json_body={
                "p_dataset_id": dataset_id,
                "p_expected_dataset_revision": expected_revision,
                "p_label": label,
            },
        )
        if isinstance(result, list):
            return DatasetVersion.from_dict(result[0])
        return DatasetVersion.from_dict(result)

    async def archive(self, dataset_id: str, expected_revision: int) -> Any:
        return await self._t.post(
            "/api/db/rpc/archive_dataset",
            json_body={"p_dataset_id": dataset_id, "p_expected_revision": expected_revision},
        )

    async def restore(self, dataset_id: str, expected_revision: int) -> Any:
        return await self._t.post(
            "/api/db/rpc/restore_dataset",
            json_body={"p_dataset_id": dataset_id, "p_expected_revision": expected_revision},
        )

    async def list_versions(
        self,
        dataset_id: str,
        *,
        limit: int = 100,
        offset: int = 0,
    ) -> list[DatasetVersion]:
        """List the immutable Dataset Versions of a dataset (table read)."""
        rows = await self._t.get(
            "/api/db/dataset_versions",
            params={
                "dataset_id": f"eq.{dataset_id}",
                "order": "created_at.desc",
                "limit": limit,
                "offset": offset,
            },
        )
        return [DatasetVersion.from_dict(r) for r in rows]

    async def schema_fields(
        self,
        schema_version_id: str,
        *,
        limit: int = 1000,
        offset: int = 0,
    ) -> list[SchemaField]:
        """List field definitions for a dataset schema version (table read)."""
        rows = await self._t.get(
            "/api/db/dataset_schema_version_fields",
            params={
                "schema_version_id": f"eq.{schema_version_id}",
                "order": "display_order.asc",
                "limit": limit,
                "offset": offset,
            },
        )
        return [SchemaField.from_dict(r) for r in rows]

    async def field_label_map(self, schema_version_id: str) -> dict[str, str]:
        """Return ``{field_id: label}`` for a dataset schema version.

        Display convenience only: stable field IDs remain the durable
        identifiers in commits and row values.
        """
        fields = await self.schema_fields(schema_version_id)
        return {str(f.field_id): f.label for f in fields}

    async def to_dataframe(
        self,
        dataset_id: str,
        *,
        filters: Optional[list[dict[str, Any]]] = None,
        sort: Optional[dict[str, str]] = None,
        field_labels: Optional[dict[str, str]] = None,
        max_items: Optional[int] = None,
    ):
        """Fetch all matching rows and return a pandas DataFrame.

        ``field_labels`` optionally renames field-UUID columns (see
        :meth:`field_label_map`).
        """
        all_rows: list[dict[str, Any]] = []
        offset = 0
        while True:
            remaining = None if max_items is None else max_items - len(all_rows)
            limit = min(1000, remaining) if remaining else 1000
            if limit <= 0:
                break
            page = await self.query_rows(
                dataset_id, filters=filters, sort=sort, limit=limit, offset=offset
            )
            all_rows.extend(page.rows)
            if not page.has_more or (max_items and len(all_rows) >= max_items):
                break
            offset += len(page.rows)

        raw_rows = [
            {"rowId": str(row.row_id), "revision": row.revision, "values": row.values}
            for row in all_rows
        ]
        return _rows_to_dataframe(raw_rows, field_labels=field_labels)

    async def version_to_dataframe(
        self,
        dataset_version_id: str,
        *,
        field_labels: Optional[dict[str, str]] = None,
        max_items: Optional[int] = None,
    ):
        """Download all rows from an immutable Dataset Version into a DataFrame.

        Frozen version rows reconstruct exactly the pinned revision rather
        than live data. ``field_labels`` optionally renames field-UUID columns.
        """
        all_rows: list[dict[str, Any]] = []
        offset = 0
        while True:
            remaining = None if max_items is None else max_items - len(all_rows)
            limit = min(1000, remaining) if remaining else 1000
            if limit <= 0:
                break
            page = await self.query_version_rows(
                dataset_version_id, limit=limit, offset=offset
            )
            all_rows.extend(page.rows)
            if (
                len(page.rows) < limit
                or (max_items and len(all_rows) >= max_items)
                or (page.total_count and offset + len(page.rows) >= page.total_count)
            ):
                break
            offset += len(page.rows)

        raw_rows = [
            {"rowId": str(row.row_id), "revision": row.revision, "values": row.values}
            for row in all_rows
        ]
        return _rows_to_dataframe(raw_rows, field_labels=field_labels)


class AsyncSheets:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list(
        self,
        *,
        select: Optional[str] = None,
        order: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[SheetInstance]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if select:
            params["select"] = select
        if order:
            params["order"] = order
        rows = await self._t.get("/api/db/sheet_instances", params=params)
        return [SheetInstance.from_dict(r) for r in rows]

    async def get(self, instance_id: str) -> SheetInstance:
        rows = await self._t.get("/api/db/sheet_instances", params={"id": f"eq.{instance_id}", "limit": 1})
        if not rows:
            raise NotFoundError("not_found", f"Sheet instance {instance_id} not found.")
        return SheetInstance.from_dict(rows[0])

    async def query_rows(
        self,
        instance_id: str,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any]:
        return await self._t.post(
            "/api/db/rpc/query_sheet_instance_rows",
            json_body={
                "p_instance_id": instance_id,
                "p_limit": limit,
                "p_offset": offset,
            },
        )


class AsyncSearch:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def search(
        self,
        *,
        query: str = "",
        project_id: Optional[str] = None,
        kind: Optional[str] = None,
        status: Optional[str] = None,
        owner_id: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        limit: int = 20,
        offset: int = 0,
    ) -> SearchPage:
        body: dict[str, Any] = {
            "p_query": query,
            "p_limit": limit,
            "p_offset": offset,
        }
        if project_id:
            body["p_project_id"] = project_id
        if kind:
            body["p_kind"] = kind
        if status:
            body["p_status"] = status
        if owner_id:
            body["p_owner_id"] = owner_id
        if date_from:
            body["p_date_from"] = date_from
        if date_to:
            body["p_date_to"] = date_to
        results = await self._t.post("/api/db/rpc/search", json_body=body)
        total = results[0]["total_count"] if results else 0
        return SearchPage(results, total)


class AsyncCatalogues:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list_schema_definitions(
        self, *, limit: int = 100, offset: int = 0, order: Optional[str] = None
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if order:
            params["order"] = order
        return await self._t.get("/api/db/dataset_schema_definitions", params=params)

    async def list_schema_versions(
        self, *, limit: int = 100, offset: int = 0
    ) -> list[dict[str, Any]]:
        return await self._t.get(
            "/api/db/dataset_schema_versions",
            params={"limit": limit, "offset": offset},
        )

    async def list_schema_version_fields(
        self,
        *,
        schema_version_id: Optional[str] = None,
        limit: int = 1000,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if schema_version_id:
            params["schema_version_id"] = f"eq.{schema_version_id}"
        return await self._t.get("/api/db/dataset_schema_version_fields", params=params)

    async def list_templates(
        self, *, limit: int = 100, offset: int = 0
    ) -> list[dict[str, Any]]:
        return await self._t.get(
            "/api/db/notebook_templates",
            params={"limit": limit, "offset": offset},
        )


class AsyncAgentOperations:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list_proposals(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get(
            "/api/db/agent_operation_proposals", params=params
        )

    async def list_proposal_events(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/agent_operation_events", params=params)

    async def list_workflows(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/agent_workflows", params=params)

    async def list_workflow_steps(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/agent_workflow_steps", params=params)

    async def list_workflow_events(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/agent_workflow_events", params=params)

    async def propose(
        self,
        *,
        workspace_id: str,
        title: str,
        summary: str,
        operation: dict[str, Any],
        provenance: dict[str, Any],
        idempotency_key: str,
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/propose_agent_operation",
            json_body={
                "p_workspace_id": workspace_id,
                "p_title": title,
                "p_summary": summary,
                "p_operation": operation,
                "p_provenance": provenance,
                "p_idempotency_key": idempotency_key,
            },
        )

    async def create_workflow(
        self,
        *,
        workspace_id: str,
        goal: str,
        plan: dict[str, Any],
        budget: dict[str, Any],
        initial_usage: dict[str, Any],
        provenance: dict[str, Any],
        idempotency_key: str,
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/create_agent_workflow",
            json_body={
                "p_workspace_id": workspace_id,
                "p_goal": goal,
                "p_plan": plan,
                "p_budget": budget,
                "p_initial_usage": initial_usage,
                "p_provenance": provenance,
                "p_idempotency_key": idempotency_key,
            },
        )

    async def advance_workflow(
        self, workflow_id: str, expected_revision: int
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/advance_agent_workflow",
            json_body={
                "p_workflow_id": workflow_id,
                "p_expected_revision": expected_revision,
            },
        )

    async def report_workflow_usage(
        self,
        workflow_id: str,
        expected_revision: int,
        *,
        tokens: int,
        cost_microusd: int,
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/report_agent_workflow_usage",
            json_body={
                "p_workflow_id": workflow_id,
                "p_expected_revision": expected_revision,
                "p_tokens": tokens,
                "p_cost_microusd": cost_microusd,
            },
        )

    async def cancel_workflow(
        self, workflow_id: str, expected_revision: int, *, reason: str
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/cancel_agent_workflow",
            json_body={
                "p_workflow_id": workflow_id,
                "p_expected_revision": expected_revision,
                "p_reason": reason,
            },
        )


class AsyncWebhooks:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list_subscriptions(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/webhook_subscriptions", params=params)

    async def list_delivery_rows(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/webhook_deliveries", params=params)

    async def create_subscription(
        self,
        *,
        workspace_id: str,
        key: str,
        url: str,
        event_types: Optional[Sequence[str]] = None,
        description: Optional[str] = None,
        max_retries: Optional[int] = None,
        failure_threshold: Optional[int] = None,
        signing_secret: Optional[str] = None,
        rate_limit_per_minute: Optional[int] = None,
    ) -> Any:
        body: dict[str, Any] = {
            "p_workspace_id": workspace_id,
            "p_key": key,
            "p_url": url,
        }
        optional = {
            "p_event_types": list(event_types) if event_types is not None else None,
            "p_description": description,
            "p_max_retries": max_retries,
            "p_failure_threshold": failure_threshold,
            "p_signing_secret": signing_secret,
            "p_rate_limit_per_minute": rate_limit_per_minute,
        }
        body.update({key: value for key, value in optional.items() if value is not None})
        return await self._t.post(
            "/api/db/rpc/create_webhook_subscription", json_body=body
        )

    async def update_subscription(
        self,
        *,
        workspace_id: str,
        subscription_id: str,
        url: Optional[str] = None,
        event_types: Optional[Sequence[str]] = None,
        description: Optional[str] = None,
        status: Optional[str] = None,
        max_retries: Optional[int] = None,
        failure_threshold: Optional[int] = None,
        rate_limit_per_minute: Optional[int] = None,
    ) -> Any:
        body: dict[str, Any] = {
            "p_workspace_id": workspace_id,
            "p_subscription_id": subscription_id,
        }
        optional = {
            "p_url": url,
            "p_event_types": list(event_types) if event_types is not None else None,
            "p_description": description,
            "p_status": status,
            "p_max_retries": max_retries,
            "p_failure_threshold": failure_threshold,
            "p_rate_limit_per_minute": rate_limit_per_minute,
        }
        body.update({key: value for key, value in optional.items() if value is not None})
        return await self._t.post(
            "/api/db/rpc/update_webhook_subscription", json_body=body
        )

    async def delete_subscription(
        self, *, workspace_id: str, subscription_id: str
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/delete_webhook_subscription",
            json_body={
                "p_workspace_id": workspace_id,
                "p_subscription_id": subscription_id,
            },
        )

    async def list_deliveries(
        self,
        *,
        workspace_id: str,
        subscription_id: Optional[str] = None,
        status: Optional[str] = None,
        event_type: Optional[str] = None,
        since: Optional[str] = None,
        until: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> Any:
        body: dict[str, Any] = {
            "p_workspace_id": workspace_id,
            "p_limit": limit,
            "p_offset": offset,
        }
        if subscription_id is not None:
            body["p_subscription_id"] = subscription_id
        if status is not None:
            body["p_status"] = status
        if event_type is not None:
            body["p_event_type"] = event_type
        if since is not None:
            body["p_since"] = since
        if until is not None:
            body["p_until"] = until
        return await self._t.post(
            "/api/db/rpc/list_webhook_deliveries", json_body=body
        )

    async def replay_delivery(self, *, workspace_id: str, delivery_id: str) -> Any:
        return await self._t.post(
            "/api/db/rpc/replay_webhook_delivery",
            json_body={
                "p_workspace_id": workspace_id,
                "p_delivery_id": delivery_id,
            },
        )

    async def replay_deliveries(
        self,
        *,
        workspace_id: str,
        subscription_id: Optional[str] = None,
        since: Optional[str] = None,
        until: Optional[str] = None,
        status: Optional[str] = None,
        limit: Optional[int] = None,
    ) -> Any:
        body: dict[str, Any] = {"p_workspace_id": workspace_id}
        if subscription_id is not None:
            body["p_subscription_id"] = subscription_id
        if since is not None:
            body["p_since"] = since
        if until is not None:
            body["p_until"] = until
        if status is not None:
            body["p_status"] = status
        if limit is not None:
            body["p_limit"] = limit
        return await self._t.post(
            "/api/db/rpc/replay_webhook_deliveries", json_body=body
        )

    async def endpoint_health(
        self,
        *,
        workspace_id: str,
        subscription_id: Optional[str] = None,
    ) -> Any:
        body: dict[str, Any] = {"p_workspace_id": workspace_id}
        if subscription_id is not None:
            body["p_subscription_id"] = subscription_id
        return await self._t.post(
            "/api/db/rpc/get_webhook_endpoint_health", json_body=body
        )


_SETTLED_STATES = ("succeeded", "failed", "cancelled")
_UUID_RE = re.compile(r"^[0-9a-f-]{36}$", re.IGNORECASE)
_DISPLAY_ID_RE = re.compile(r"^PL-\d+$", re.IGNORECASE)


class AsyncPlugins:
    """Call operations that installed plugins declare (see ``PluginsResource``)."""

    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def call(
        self, key: str, operation: str, input: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        result = await self._t.post(
            f"/api/plugins/{key}/{operation}", json_body={"input": input or {}}
        )
        return result["output"]

    async def trust(self) -> dict[str, Any]:
        """Who signed the plugins (see ``PluginsResource.trust``)."""
        return await self._t.get("/api/plugins/trust")

    async def catalogue(self) -> list[dict[str, Any]]:
        """The plugins the lab can add."""
        return (await self._t.get("/api/plugins/catalogue"))["plugins"]


class AsyncPeople:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list_absences(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/member_absences", params=params)

    async def list_group_mappings(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/idp_group_mappings", params=params)

    async def list_directory_sync_tokens(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        """Directory sync (SCIM) tokens; the secret is never returned."""
        return await self._t.get("/api/db/scim_tokens", params=params)

    async def list_directory_sync_groups(
        self, *, params: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        return await self._t.get("/api/db/scim_groups", params=params)

    async def directory_sync_status(self, *, workspace_id: str) -> Any:
        return await self._t.post(
            "/api/db/rpc/directory_sync_status",
            json_body={"p_workspace_id": workspace_id},
        )

    async def revoke_directory_sync_token(self, *, token_id: str) -> Any:
        return await self._t.post(
            "/api/db/rpc/revoke_scim_token", json_body={"p_id": token_id}
        )

    async def preview_handover(self, *, workspace_id: str, user_id: str) -> Any:
        return await self._t.post(
            "/api/db/rpc/preview_member_handover",
            json_body={"p_workspace_id": workspace_id, "p_user_id": user_id},
        )

    async def hand_over_work(
        self,
        *,
        workspace_id: str,
        from_user_id: str,
        to_user_id: str,
        selection: Sequence[str],
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/hand_over_member_work",
            json_body={
                "p_workspace_id": workspace_id,
                "p_from_user_id": from_user_id,
                "p_to_user_id": to_user_id,
                "p_selection": list(selection),
            },
        )

    async def set_absence(
        self,
        *,
        workspace_id: str,
        starts_on: str,
        ends_on: str,
        delegate_user_id: Optional[str] = None,
        note: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> Any:
        body: dict[str, Any] = {
            "p_workspace_id": workspace_id,
            "p_starts_on": starts_on,
            "p_ends_on": ends_on,
            "p_delegate_user_id": delegate_user_id,
        }
        if note is not None:
            body["p_note"] = note
        if user_id is not None:
            body["p_user_id"] = user_id
        return await self._t.post("/api/db/rpc/set_member_absence", json_body=body)

    async def cancel_absence(self, *, absence_id: str) -> Any:
        return await self._t.post(
            "/api/db/rpc/cancel_member_absence",
            json_body={"p_absence_id": absence_id},
        )

    async def set_group_mapping(
        self, *, workspace_id: str, group_name: str, role: str
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/set_idp_group_mapping",
            json_body={
                "p_workspace_id": workspace_id,
                "p_group_name": group_name,
                "p_role": role,
            },
        )

    async def remove_group_mapping(self, *, mapping_id: str) -> Any:
        return await self._t.post(
            "/api/db/rpc/remove_idp_group_mapping",
            json_body={"p_id": mapping_id},
        )

    async def adopt_group_roles(self, *, workspace_id: str) -> Any:
        return await self._t.post(
            "/api/db/rpc/adopt_group_roles",
            json_body={"p_workspace_id": workspace_id},
        )


class AsyncPipelines:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def list(self, *, params: Optional[dict[str, Any]] = None) -> list[dict[str, Any]]:
        return await self._t.get(
            "/api/db/pipeline_definitions", params={"order": "key.asc", **(params or {})}
        )

    async def get(self, id_or_key: str) -> Optional[dict[str, Any]]:
        column = "id" if _UUID_RE.match(id_or_key) else "display_id" if _DISPLAY_ID_RE.match(id_or_key) else "key"
        if column == "display_id":
            id_or_key = id_or_key.upper()
        rows = await self._t.get(
            "/api/db/pipeline_definitions", params={column: f"eq.{id_or_key}", "limit": 1}
        )
        return rows[0] if rows else None

    async def versions(self, definition_id: str) -> list[dict[str, Any]]:
        return await self._t.get(
            "/api/db/pipeline_definition_versions",
            params={"definition_id": f"eq.{definition_id}", "order": "version.desc"},
        )

    async def runs(
        self,
        *,
        definition_version_id: Optional[str] = None,
        status: Optional[str] = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"order": "started_at.desc", "limit": limit}
        if definition_version_id:
            params["definition_version_id"] = f"eq.{definition_version_id}"
        if status:
            params["status"] = f"eq.{status}"
        return await self._t.get("/api/db/pipeline_runs", params=params)

    async def get_run(self, run_id: str) -> Optional[dict[str, Any]]:
        rows = await self._t.get(
            "/api/db/pipeline_runs", params={"id": f"eq.{run_id}", "limit": 1}
        )
        return rows[0] if rows else None

    async def run_logs(self, run_id: str) -> list[dict[str, Any]]:
        """Ordered log entries; a Python step's carry ``detail.logs`` and ``detail.line``."""
        return await self._t.get(
            "/api/db/pipeline_run_logs",
            params={"run_id": f"eq.{run_id}", "order": "sequence.asc"},
        )

    async def run_outputs(self, run_id: str) -> list[dict[str, Any]]:
        return await self._t.get(
            "/api/db/pipeline_run_outputs",
            params={"run_id": f"eq.{run_id}", "order": "created_at.asc"},
        )

    async def trigger(
        self,
        *,
        definition_id: str,
        webhook_token: str,
        idempotency_key: str,
        parameters: Optional[dict[str, Any]] = None,
        input_versions: Optional[dict[str, str]] = None,
    ) -> dict[str, Any]:
        """Start a run of the published version through the pipeline's webhook.

        ``webhook_token`` is the pipeline's own secret (shown once when the webhook is
        enabled in the app), not your API credential. Repeating a call with the same
        ``idempotency_key`` and inputs returns the same run.
        """
        body: dict[str, Any] = {}
        if parameters is not None:
            body["parameters"] = parameters
        if input_versions is not None:
            body["inputVersions"] = input_versions
        _, result = await self._t.send_with_bearer(
            "POST",
            f"/api/pipelines/webhook/{definition_id}",
            webhook_token,
            json_body=body,
            headers={"Idempotency-Key": idempotency_key},
        )
        return result

    async def wait_for_run(
        self, run_id: str, *, timeout: float = 300.0, interval: float = 2.0
    ) -> dict[str, Any]:
        """Poll until the run settles (or ``timeout`` seconds pass) and return its row."""
        deadline = time.monotonic() + timeout
        while True:
            run = await self.get_run(run_id)
            if run is None:
                raise LookupError(f"Run {run_id} was not found.")
            if run["status"] in _SETTLED_STATES:
                return run
            if time.monotonic() + interval > deadline:
                raise TimeoutError(f"Run {run_id} is still {run['status']}.")
            await asyncio.sleep(interval)

    async def create(
        self,
        *,
        workspace_id: str,
        key: str,
        name: str,
        description: Optional[str] = None,
    ) -> Any:
        """Make an empty pipeline. Give it steps with ``push_version_file`` or ``create_draft``."""
        body: dict[str, Any] = {"p_workspace_id": workspace_id, "p_key": key, "p_name": name}
        if description is not None:
            body["p_description"] = description
        # A lab action, reached through the generic RPC path rather than a dedicated wrapper.
        rpc = "create_pipeline_definition"
        return await self._t.post(f"/api/db/rpc/{rpc}", json_body=body)

    async def create_draft(
        self, *, workspace_id: str, definition_id: str, configuration: dict[str, Any]
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/create_pipeline_definition_version",
            json_body={
                "p_workspace_id": workspace_id,
                "p_definition_id": definition_id,
                "p_configuration": configuration,
            },
        )

    async def save_draft(
        self,
        *,
        workspace_id: str,
        version_id: str,
        expected_revision: int,
        configuration: dict[str, Any],
    ) -> Any:
        return await self._t.post(
            "/api/db/rpc/update_pipeline_definition_version_draft",
            json_body={
                "p_workspace_id": workspace_id,
                "p_version_id": version_id,
                "p_expected_revision": expected_revision,
                "p_configuration": configuration,
            },
        )

    async def record_version_push(
        self, *, workspace_id: str, version_id: str, commit: Optional[str] = None
    ) -> Any:
        """Say that the version file was just pushed into this draft: who, when, and the commit.

        Changes nothing else and never publishes. ``push_version_file`` calls it.
        """
        body: dict[str, Any] = {"p_workspace_id": workspace_id, "p_version_id": version_id}
        if commit:
            body["p_commit"] = commit
        return await self._t.post("/api/db/rpc/record_pipeline_version_push", json_body=body)

    async def sync_step(
        self,
        *,
        workspace_id: str,
        definition_id: str,
        code: str,
        step: Optional[str] = None,
        requirements: Optional[list[str]] = None,
        python_runtime: Optional[str] = None,
    ) -> tuple[Any, bool]:
        """Put local Python into a pipeline step as a draft; returns ``(version, created)``.

        Updates the open draft if there is one, otherwise starts a new draft from the
        latest version. Nothing is published. For a notebook, pass
        ``notebook_to_python(...)`` as ``code``.
        """
        check_source(code)
        versions = await self.versions(definition_id)
        draft = next((v for v in versions if v["lifecycle"] == "draft"), None)
        base = draft or (versions[0] if versions else None)
        if base is None:
            raise LookupError("The pipeline has no version to start from.")
        configuration = apply_step_source(
            base["configuration"],
            code,
            step=step,
            requirements=requirements,
            python_runtime=python_runtime,
        )
        if draft:
            version = await self.save_draft(
                workspace_id=workspace_id,
                version_id=draft["id"],
                expected_revision=draft["revision"],
                configuration=configuration,
            )
            return version, False
        version = await self.create_draft(
            workspace_id=workspace_id, definition_id=definition_id, configuration=configuration
        )
        return version, True

    # -- The version file (Advanced mode) -----------------------------------

    async def set_start_rules(
        self, workspace_id: str, definition_id: str, rules: dict[str, Any]
    ) -> Any:
        """Replace the rules across a pipeline's starts (hours, new rows, waiting, missed runs); ``{}`` clears them."""
        # A lab action, reached through the generic RPC path rather than a dedicated wrapper.
        name = "set_pipeline_start_rules"
        return await self._t.post(
            f"/api/db/rpc/{name}",
            json_body={
                "p_workspace_id": workspace_id,
                "p_definition_id": definition_id,
                "p_rules": rules,
            },
        )

    async def parameter_sets(self) -> list[dict[str, Any]]:
        """The workspace's reusable parameter sets (`include:` in a version file names them by key)."""
        return await self._t.get("/api/db/pipeline_parameter_sets", params={"order": "key.asc"})

    async def _sets_by_key(self) -> dict[str, Any]:
        return {row["key"]: row["parameters"] for row in await self.parameter_sets()}

    async def _datasets_by_number(self, text: str) -> dict[str, str]:
        numbers = dataset_numbers(text)
        if not numbers:
            return {}
        rows = await self._t.get(
            "/api/db/datasets",
            params={"display_id": f"in.({','.join(numbers)})", "select": "id,display_id"},
        )
        return {row["display_id"]: row["id"] for row in rows}

    async def read_version_file(
        self,
        text: str,
        *,
        pipeline: Optional[Sequence[str]] = None,
        python_runtime: Optional[str] = None,
        sets: Optional[dict[str, Any]] = None,
        datasets: Optional[dict[str, str]] = None,
    ) -> dict[str, Any]:
        """Check a version file on the server: ``{"ok", "configuration", "problems", "lineCount"}``.

        Saves nothing. It judges the file by the rules the editor uses and answers each
        mistake with its line and column. ``pipeline`` names (display id, key) the file's
        ``pipeline:`` line must be one of; ``datasets`` maps the numbers it uses (``DS-0298``)
        to ids.
        """
        body: dict[str, Any] = {"text": text}
        if pipeline:
            body["pipeline"] = list(pipeline)
        if python_runtime:
            body["pythonRuntime"] = python_runtime
        if sets:
            body["sets"] = sets
        if datasets:
            body["datasets"] = datasets
        return await self._t.post("/api/pipelines/version-file", json_body=body)

    async def write_version_file(
        self,
        configuration: dict[str, Any],
        *,
        pipeline: str,
        version: Optional[int] = None,
        title: Optional[str] = None,
        start_rules: Optional[dict[str, Any]] = None,
    ) -> str:
        """A stored version written out as its version file (YAML text)."""
        body: dict[str, Any] = {"configuration": configuration, "pipeline": pipeline}
        if version is not None:
            body["version"] = version
        if title:
            body["title"] = title
        if start_rules:
            body["startRules"] = start_rules
        return (await self._t.post("/api/pipelines/version-file", json_body=body))["text"]

    async def pull_version_file(self, id_or_key: str, *, version: Optional[int] = None) -> str:
        """The open draft (or latest version, or ``version``) of a pipeline as its version file."""
        definition = await self.get(id_or_key)
        if definition is None:
            raise LookupError(f"No pipeline is called {id_or_key}.")
        versions = await self.versions(definition["id"])
        if version is not None:
            row = next((v for v in versions if v["version"] == version), None)
        else:
            row = next((v for v in versions if v["lifecycle"] == "draft"), versions[0] if versions else None)
        if row is None:
            raise LookupError("The pipeline has no version to write out.")
        return await self.write_version_file(
            row["configuration"],
            pipeline=definition.get("display_id") or definition["key"],
            version=row["version"],
            title=definition.get("name"),
            start_rules=definition.get("start_rules"),
        )

    async def push_version_file(
        self, id_or_key: str, text: str, *, commit: Optional[str] = None
    ) -> tuple[Any, bool]:
        """Save a version file as a draft of an Advanced or new, empty pipeline; returns ``(version, created)``.

        Updates the open draft, or starts one. A file with a mistake raises
        ``VersionFileError`` and saves nothing. Nothing is published: runs keep using the
        published version until a person publishes the draft. The push is recorded on the
        draft (who, when, and ``commit`` if given) with ``record_version_push``.
        """
        definition = await self.get(id_or_key)
        if definition is None:
            raise LookupError(f"No pipeline is called {id_or_key}.")
        versions = await self.versions(definition["id"])
        draft = next((v for v in versions if v["lifecycle"] == "draft"), None)
        base = draft or (versions[0] if versions else None)
        configuration = base["configuration"] if base else {"mode": "advanced"}
        if configuration.get("mode") != "advanced":
            raise ValueError(
                "This pipeline is not Advanced. Convert it in the app first (the ⋯ menu), then push."
            )
        result = await self.read_version_file(
            text,
            pipeline=[n for n in (definition.get("display_id"), definition["key"]) if n],
            python_runtime=configuration.get("pythonRuntime"),
            sets=await self._sets_by_key(),
            datasets=await self._datasets_by_number(text),
        )
        if not result["ok"]:
            raise VersionFileError(result["problems"])
        workspace_id = definition["workspace_id"]
        if draft:
            version = await self.save_draft(
                workspace_id=workspace_id,
                version_id=draft["id"],
                expected_revision=draft["revision"],
                configuration=result["configuration"],
            )
            created = False
        else:
            version = await self.create_draft(
                workspace_id=workspace_id,
                definition_id=definition["id"],
                configuration=result["configuration"],
            )
            created = True
        row = version[0] if isinstance(version, list) and version else version
        if isinstance(row, dict) and row.get("id"):
            await self.record_version_push(workspace_id=workspace_id, version_id=row["id"], commit=commit)
        rules = result.get("startRules")
        if rules and rules != definition.get("start_rules"):
            await self.set_start_rules(workspace_id, definition["id"], rules)
        return version, created


class AsyncFacility:
    def __init__(self, transport: AsyncHttpTransport) -> None:
        self._t = transport

    async def create_supplier_model(
        self,
        *,
        key: str,
        name: str,
        prefix: str,
        description: str,
        fields: Any,
    ) -> Any:
        body: dict[str, Any] = {
            "p_key": key,
            "p_name": name,
            "p_prefix": prefix,
            "p_description": description,
            "p_fields": fields,
        }
        return await self._t.post("/api/db/rpc/create_supplier_model", json_body=body)

    async def set_model_supplier_list(
        self,
        *,
        model_key: str,
        enabled: bool,
    ) -> Any:
        body: dict[str, Any] = {
            "p_model_key": model_key,
            "p_enabled": enabled,
        }
        return await self._t.post("/api/db/rpc/set_model_supplier_list", json_body=body)

    async def set_reagent_order_price(
        self,
        *,
        order_id: str,
        total_price: float,
        currency: Optional[str] = None,
    ) -> Any:
        body: dict[str, Any] = {
            "p_order_id": order_id,
            "p_total_price": total_price,
        }
        if currency is not None:
            body["p_currency"] = currency
        return await self._t.post("/api/db/rpc/set_reagent_order_price", json_body=body)

    async def set_instrument_rate(
        self,
        *,
        instrument_id: str,
        rate_per_hour: float,
        currency: Optional[str] = None,
    ) -> Any:
        body: dict[str, Any] = {
            "p_instrument_id": instrument_id,
            "p_rate_per_hour": rate_per_hour,
        }
        if currency is not None:
            body["p_currency"] = currency
        return await self._t.post("/api/db/rpc/set_instrument_rate", json_body=body)

    async def report_spend_lines(
        self,
        *,
        workspace_id: str,
        from_: str,
        to: str,
    ) -> Any:
        body: dict[str, Any] = {
            "p_workspace_id": workspace_id,
            "p_from": from_,
            "p_to": to,
        }
        return await self._t.post("/api/db/rpc/report_spend_lines", json_body=body)

    async def report_usage_lines(
        self,
        *,
        workspace_id: str,
        from_: str,
        to: str,
    ) -> Any:
        body: dict[str, Any] = {
            "p_workspace_id": workspace_id,
            "p_from": from_,
            "p_to": to,
        }
        return await self._t.post("/api/db/rpc/report_usage_lines", json_body=body)

    async def report_project_status(
        self,
        *,
        workspace_id: str,
        from_: str,
        to: str,
        project_id: Optional[str] = None,
    ) -> Any:
        body: dict[str, Any] = {
            "p_workspace_id": workspace_id,
            "p_from": from_,
            "p_to": to,
        }
        if project_id is not None:
            body["p_project_id"] = project_id
        return await self._t.post("/api/db/rpc/report_project_status", json_body=body)

    async def save_scheduled_report(
        self,
        *,
        name: str,
        kind: str,
        period: str,
        frequency: str,
        recipient_user_ids: Any,
        id: Optional[str] = None,
        project_id: Optional[str] = None,
        open_hours: Optional[Any] = None,
        weekday: Optional[float] = None,
        month_day: Optional[float] = None,
        send_hour: Optional[float] = None,
        time_zone: Optional[str] = None,
        active: Optional[bool] = None,
    ) -> Any:
        body: dict[str, Any] = {
            "p_name": name,
            "p_kind": kind,
            "p_period": period,
            "p_frequency": frequency,
            "p_recipient_user_ids": recipient_user_ids,
        }
        if id is not None:
            body["p_id"] = id
        if project_id is not None:
            body["p_project_id"] = project_id
        if open_hours is not None:
            body["p_open_hours"] = open_hours
        if weekday is not None:
            body["p_weekday"] = weekday
        if month_day is not None:
            body["p_month_day"] = month_day
        if send_hour is not None:
            body["p_send_hour"] = send_hour
        if time_zone is not None:
            body["p_time_zone"] = time_zone
        if active is not None:
            body["p_active"] = active
        return await self._t.post("/api/db/rpc/save_scheduled_report", json_body=body)

    async def set_scheduled_report_active(
        self,
        *,
        id: str,
        active: bool,
    ) -> Any:
        body: dict[str, Any] = {
            "p_id": id,
            "p_active": active,
        }
        return await self._t.post("/api/db/rpc/set_scheduled_report_active", json_body=body)

    async def send_scheduled_report_now(
        self,
        *,
        id: str,
    ) -> Any:
        body: dict[str, Any] = {
            "p_id": id,
        }
        return await self._t.post("/api/db/rpc/send_scheduled_report_now", json_body=body)

    async def delete_scheduled_report(
        self,
        *,
        id: str,
    ) -> Any:
        body: dict[str, Any] = {
            "p_id": id,
        }
        return await self._t.post("/api/db/rpc/delete_scheduled_report", json_body=body)
