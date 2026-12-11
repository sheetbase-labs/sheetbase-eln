"""The lab areas are namespaces over the typed RPCs: ``client.samples``, ``client.shipments`` ..."""
from __future__ import annotations

import json

import pytest

from sheetbase import AsyncSheetbaseClient, SheetbaseClient

AREAS = (
    "samples", "storage", "materials", "instruments", "shipments",
    "studies", "reviews", "plates", "analyses", "comments",
)


def test_every_area_is_on_both_clients(mock_transport, base_url, credential, scopes):
    client = SheetbaseClient(base_url=base_url, credential=credential, scopes=scopes)
    for area in AREAS:
        assert getattr(client, area).NAMES, area


def test_every_lab_rpc_is_in_exactly_one_area():
    from sheetbase._generated import lab
    from sheetbase._generated.rpc import Rpc

    seen: dict[str, str] = {}
    for area in AREAS:
        for name in getattr(lab, area.capitalize()).NAMES:
            assert name not in seen, f"{name} is in {seen[name]} and {area}"
            seen[name] = area
            assert name in Rpc.NAMES
    for needed in ("register_samples", "create_shipment", "approve_review", "create_study", "create_instrument"):
        assert needed in seen


def test_a_method_posts_the_rpc(mock_transport, base_url, credential, scopes):
    route = mock_transport.post("/api/db/rpc/create_shipment").respond(200, json={"id": "s1"})
    client = SheetbaseClient(base_url=base_url, credential=credential, scopes=scopes)
    assert client.shipments.create_shipment(direction="inbound", counterparty="Supplier") == {"id": "s1"}
    assert json.loads(route.calls.last.request.content) == {"p_direction": "inbound", "p_counterparty": "Supplier"}


async def test_the_async_client_has_the_same_areas(mock_transport, base_url, credential, scopes):
    route = mock_transport.post("/api/db/rpc/cancel_shipment").respond(200, json={"ok": True})
    async with AsyncSheetbaseClient(base_url=base_url, credential=credential, scopes=scopes) as client:
        for area in AREAS:
            assert getattr(client, area).NAMES, area
        await client.shipments.cancel_shipment(shipment_id="s1", reason="Withdrawn")
    assert json.loads(route.calls.last.request.content) == {"p_shipment_id": "s1", "p_reason": "Withdrawn"}
