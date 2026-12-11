"""Shipments over the namespace, checked through the shipments table."""
from __future__ import annotations

import pytest
from _helpers import first

from sheetbase.errors import SheetbaseError


def test_an_outbound_shipment_is_sent_and_received(client, unique):
    made = first(
        client.shipments.create_shipment(
            direction="outbound",
            counterparty=f"Partner lab {unique}",
            carrier="Courier",
            items=[{"title": f"Plasmid prep {unique}", "quantity": 2, "unit": "tube"}],
        )
    )
    assert made["status"] == "draft"
    assert made["direction"] == "outbound"

    client.shipments.update_shipment(shipment_id=made["id"], tracking_reference=f"TRK-{unique}")
    sent = first(
        client.shipments.mark_shipment_in_transit(shipment_id=made["id"], shipped_on="2026-12-01")
    )
    assert sent["status"] == "in_transit"
    assert sent["tracking_reference"] == f"TRK-{unique}"

    items = client.tables.shipment_items.list(where={"shipment_id": made["id"]})
    assert [item["title"] for item in items] == [f"Plasmid prep {unique}"]
    client.shipments.receive_shipment(
        shipment_id=made["id"],
        condition_note="Arrived cold",
        results=[{"item_id": items[0]["id"], "received": True, "note": "Intact"}],
    )
    assert client.tables.shipment_items.get(items[0]["id"])["received"] is True
    stored = client.tables.shipments.get(made["id"])
    assert stored is not None
    assert stored["status"] == "received"


def test_a_draft_shipment_can_be_cancelled(client, unique):
    made = first(
        client.shipments.create_shipment(
            direction="inbound", counterparty=f"Supplier {unique}", items=[{"title": "Buffer", "quantity": 1}]
        )
    )
    client.shipments.cancel_shipment(shipment_id=made["id"], reason="Order withdrawn")
    stored = client.tables.shipments.get(made["id"])
    assert stored is not None
    assert stored["status"] == "cancelled"
    with pytest.raises(SheetbaseError):
        client.shipments.mark_shipment_in_transit(shipment_id=made["id"])


def test_a_bad_direction_is_refused(client):
    with pytest.raises(SheetbaseError):
        client.shipments.create_shipment(
            direction="sideways", counterparty="Nobody", items=[{"title": "Buffer"}]
        )
